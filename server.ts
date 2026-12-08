if (!process.env.PURPLEMUX_CLI) process.env.PURPLEMUX_CLI = '1';
import './src/lib/pristine-env';
import { createServer, request as httpRequest } from 'http';
import type { IncomingMessage, ServerResponse } from 'http';
import { createConnection } from 'net';
import path from 'path';
import next from 'next';
import { WebSocketServer } from 'ws';
import { verifyRequestSession, extractCookie } from './src/lib/auth';
import { verifyTokenValue } from './src/lib/cli-token';
import { NODE_COOKIE, isRemoteProxyPath, isRemoteProxyWsPath, type IRemoteNode } from './src/lib/remote-node-protocol';
import { getRemoteNode } from './src/lib/remote-nodes';
import { proxyRemoteHttp, proxyRemoteWebSocket } from './src/lib/remote-node-proxy';
import { handleConnection, gracefulShutdown } from './src/lib/terminal-server';
import { handleInstallConnection, gracefulInstallShutdown } from './src/lib/install-server';
import { handleTimelineConnection, gracefulTimelineShutdown } from './src/lib/timeline-server';
import { handleSyncConnection, gracefulSyncShutdown } from './src/lib/sync-server';
import { handleStatusConnection, gracefulStatusShutdown } from './src/lib/status-server';
import { getStatusManager } from './src/lib/status-manager';
import { ensureHookSettings, removePortFile } from './src/lib/hook-settings';
import { enqueueSystemToast } from './src/lib/sync-server';
import { getCliToken } from './src/lib/cli-token';
import { acquireLock, releaseLock, registerLockCleanup } from './src/lib/lock';
import { scanSessions, applyConfig } from './src/lib/tmux';
import { initWorkspaceStore, getWorkspaces, writeAllWorkspacePrompts } from './src/lib/workspace-store';
import { autoResumeOnStartup } from './src/lib/auto-resume';
import { initAuthCredentials } from './src/lib/auth-credentials';
import { initConfigStore, getConfig } from './src/lib/config-store';
import { listInterfaceIps, resolveBindPlan } from './src/lib/network-access';
import { getCurrentSpec, initAccessFilter, isRequestAllowed, setBoundHost } from './src/lib/access-filter';
import { initShellPath } from './src/lib/preflight';
import { cleanupExpiredUploads } from './src/lib/uploads-store';
import { startIdleTabReclamation, stopIdleTabReclamation } from './src/lib/idle-tab-reclaimer';
import { cleanupOrphanSessionStats } from './src/lib/session-stats';
import { createLogger } from './src/lib/logger';
import { getScheduledTaskScheduler } from './src/lib/scheduled-task-scheduler';
import pkg from './package.json';
import { initAppUpdates } from './src/lib/app-update-server';
import { createDevRequestHandler } from './src/lib/dev-request-handler';
import { installProcessFatalObserver } from './src/lib/process-fatal-observer';

const log = createLogger('server');
const dev = process.env.NODE_ENV !== 'production';
installProcessFatalObserver();

const verifyRequestAuth = async (request: IncomingMessage): Promise<boolean> => {
  const cliToken = request.headers['x-pmux-token'];
  if (typeof cliToken === 'string' && verifyTokenValue(cliToken)) return true;
  return verifyRequestSession(request.headers.cookie);
};

const resolveRemoteNode = async (request: IncomingMessage): Promise<IRemoteNode | null> => {
  const nodeId = extractCookie(request.headers.cookie ?? '', NODE_COOKIE);
  if (!nodeId) return null;
  return getRemoteNode(nodeId);
};

const withUpgradeGuard = (
  handler: (request: IncomingMessage, socket: import('stream').Duplex, head: Buffer) => Promise<void>,
) => (request: IncomingMessage, socket: import('stream').Duplex, head: Buffer) => {
  handler(request, socket, head).catch((error) => {
    log.error({ err: error }, 'WebSocket upgrade failed');
    if (!socket.destroyed) socket.destroy();
  });
};

const rejectUnauthorized = (res: ServerResponse) => {
  res.writeHead(401, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify({ error: 'Unauthorized', code: 'UNAUTHORIZED' }));
};

const parseRequestPathname = (rawUrl: string | undefined, port: number): string | null => {
  if (!rawUrl) return null;
  try {
    return stripBase(new URL(rawUrl, `http://localhost:${port}`).pathname);
  } catch {
    return null;
  }
};

const tryRemoteHttpProxy = async (
  req: IncomingMessage,
  res: ServerResponse,
  port: number,
): Promise<boolean> => {
  const pathname = parseRequestPathname(req.url, port);
  if (!pathname || !isRemoteProxyPath(pathname)) return false;
  const node = await resolveRemoteNode(req);
  if (!node) return false;
  if (!(await verifyRequestAuth(req))) {
    rejectUnauthorized(res);
    return true;
  }
  proxyRemoteHttp(req, res, node);
  return true;
};

const WS_PATHS = new Set(['/api/terminal', '/api/timeline', '/api/sync', '/api/status', '/api/install']);

const createWsServers = () => {
  const wss = new WebSocketServer({ noServer: true });
  wss.on('connection', handleConnection);

  const timelineWss = new WebSocketServer({ noServer: true });
  timelineWss.on('connection', handleTimelineConnection);

  const syncWss = new WebSocketServer({ noServer: true });
  syncWss.on('connection', handleSyncConnection);

  const statusWss = new WebSocketServer({ noServer: true });
  statusWss.on('connection', handleStatusConnection);

  const installWss = new WebSocketServer({ noServer: true });
  installWss.on('connection', handleInstallConnection);

  return { wss, timelineWss, syncWss, statusWss, installWss };
};

const handleWsUpgrade = (
  { wss, timelineWss, syncWss, statusWss, installWss }: ReturnType<typeof createWsServers>,
  request: IncomingMessage,
  socket: import('stream').Duplex,
  head: Buffer,
  port: number,
) => {
  const url = new URL(request.url ?? '', `http://localhost:${port}`);
  const pathname = stripBase(url.pathname);

  if (pathname === '/api/terminal') {
    const sessionId = url.searchParams.get('session');
    wss.handleUpgrade(request, socket, head, (ws) => {
      wss.emit('connection', ws, request, sessionId);
    });
  } else if (pathname === '/api/timeline') {
    timelineWss.handleUpgrade(request, socket, head, (ws) => {
      timelineWss.emit('connection', ws, request);
    });
  } else if (pathname === '/api/sync') {
    syncWss.handleUpgrade(request, socket, head, (ws) => {
      syncWss.emit('connection', ws);
    });
  } else if (pathname === '/api/status') {
    statusWss.handleUpgrade(request, socket, head, (ws) => {
      statusWss.emit('connection', ws);
    });
  } else if (pathname === '/api/install') {
    installWss.handleUpgrade(request, socket, head, (ws) => {
      installWss.emit('connection', ws, request);
    });
  }
};

const NO_AUTH_WS_PATHS = new Set(['/api/install']);

// 站点挂到子路径时（basePath=/purplemux），Next 的页面/静态资源仍需要
// 完整路径，但本文件里对 /api/* 与 /_next/* 的匹配必须用剥离前缀后的路径。
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { resolveBasePath } = require('./scripts/read-base-path.cjs') as {
  resolveBasePath: (appDir?: string, options?: { useBuildArtifact?: boolean; artifactDir?: string }) => {
    basePath: string;
    baked: string | undefined;
    configured: string;
  };
};

/**
 * 实际运行的应用目录：生产为安装目录（npm 包只发布 .next/standalone/），
 * 开发为仓库根目录。全局命令的 cwd 不一定是安装目录，所以不能只看 process.cwd()。
 *
 * Electron 下配置文件在 asar 内、standalone 产物在 asar.unpacked，
 * 因此两者可能不是同一个目录。
 */
const configDir = (): string => process.env.__PMUX_APP_DIR || process.cwd();
const artifactDir = (): string =>
  process.env.__PMUX_APP_DIR_UNPACKED || process.env.__PMUX_APP_DIR || process.cwd();

/**
 * basePath 由 Next 在构建期固化；运行期必须以「实际运行的构建产物」为准，
 * 否则会出现「WebSocket 用新前缀、Next 页面路由用旧前缀」的错配。
 *
 * 开发期不读构建产物：Next 会重新读取 next.config，此时引用上一次构建的
 * 产物反而会让前后端前缀不一致。
 */
const { basePath: BASE_PATH, baked, configured } = resolveBasePath(configDir(), {
  useBuildArtifact: !dev,
  artifactDir: artifactDir(),
});
if (!dev && baked === undefined) {
  console.warn(
    '[basePath] 未找到构建产物（.next/standalone/.next/required-server-files.json），' +
      `运行期改用配置文件的 basePath（${configured || '(根路径)'}）；` +
      '若页面路由前缀与此处不一致，请重新构建。',
  );
} else if (baked !== undefined && configured !== baked) {
  console.warn(
    `[basePath] 构建产物为 ${baked || '(根路径)'}，配置文件为 ${configured || '(根路径)'}；` +
      'basePath 需重新构建才生效，运行期使用构建值。',
  );
}

// 把运行期前缀写回环境变量：独立 tsup 打包的服务端模块（uploads-store 等）
// 拿不到 Next 的构建期内联，只能读这个变量，从而与 Next 侧使用同一前缀。
process.env.NEXT_PUBLIC_BASE_PATH = BASE_PATH;

// 请求里的 pathname 是 percent-encoded 形态，BASE_PATH 可能是原始形态。
// 两者都做一次归一化再比较，避免非 ASCII 前缀永不匹配。
const encodedBasePath = BASE_PATH ? encodeURI(BASE_PATH) : '';

const stripBase = (pathname: string): string => {
  if (!BASE_PATH) return pathname;
  const candidates = [BASE_PATH, encodedBasePath];
  for (const base of candidates) {
    if (pathname === base) return '/';
    if (pathname.startsWith(`${base}/`)) return pathname.slice(base.length) || '/';
  }
  return pathname;
};

const shutdownWs = async () => {
  stopIdleTabReclamation();
  gracefulTimelineShutdown();
  gracefulSyncShutdown();
  gracefulStatusShutdown();
  gracefulInstallShutdown();
  await gracefulShutdown();
};

// --- Production: HTTP proxy to Next.js standalone ---

const proxyRequest = (req: IncomingMessage, res: ServerResponse, internalPort: number) => {
  const proxyReq = httpRequest(
    {
      hostname: '127.0.0.1',
      port: internalPort,
      path: req.url,
      method: req.method,
      headers: req.headers,
    },
    (proxyRes) => {
      res.writeHead(proxyRes.statusCode!, proxyRes.headers);
      proxyRes.pipe(res);
    },
  );
  proxyReq.on('error', () => {
    if (!res.headersSent) {
      res.writeHead(502);
      res.end('Bad Gateway');
    }
  });
  req.pipe(proxyReq);
};

const proxyUpgrade = (req: IncomingMessage, socket: import('stream').Duplex, head: Buffer, internalPort: number) => {
  const proxySocket = createConnection({ host: '127.0.0.1', port: internalPort }, () => {
    const reqLine = `${req.method} ${req.url} HTTP/1.1\r\n`;
    const headers = Object.entries(req.headers)
      .map(([k, v]) => `${k}: ${Array.isArray(v) ? v.join(', ') : v}`)
      .join('\r\n');
    proxySocket.write(reqLine + headers + '\r\n\r\n');
    if (head.length > 0) proxySocket.write(head);
    socket.pipe(proxySocket).pipe(socket);
  });
  proxySocket.on('error', () => socket.destroy());
  socket.on('error', () => proxySocket.destroy());
};

const getFreePort = (): Promise<number> =>
  new Promise((resolve, reject) => {
    const srv = createServer();
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address() as { port: number };
      srv.close(() => resolve(port));
    });
    srv.on('error', reject);
  });

const listenWithFallback = (server: import('http').Server, port: number, host: string): Promise<number> =>
  new Promise((resolve, reject) => {
    const onError = (err: NodeJS.ErrnoException) => {
      if (err.code === 'EADDRINUSE') {
        log.warn(`Port ${port} is in use, finding an available port...`);
        server.removeListener('error', onError);
        server.on('error', reject);
        server.listen(0, host, () => {
          resolve((server.address() as { port: number }).port);
        });
      } else {
        reject(err);
      }
    };
    server.on('error', onError);
    server.listen(port, host, () => {
      resolve((server.address() as { port: number }).port);
    });
  });

const waitForPort = (port: number, timeoutMs = 10_000): Promise<void> =>
  new Promise((resolve, reject) => {
    const deadline = Date.now() + timeoutMs;
    const check = () => {
      if (Date.now() > deadline) {
        reject(new Error(`Standalone server failed to start on port ${port}`));
        return;
      }
      const sock = createConnection({ host: '127.0.0.1', port });
      sock.on('connect', () => {
        sock.destroy();
        resolve();
      });
      sock.on('error', () => setTimeout(check, 50));
    };
    check();
  });

// --- Start ---

interface IStartOptions {
  port?: number;
}

interface IStartResult {
  port: number;
  shutdown: () => Promise<void>;
}

const rejectRequest = (res: ServerResponse) => {
  res.writeHead(403, { 'Content-Type': 'text/plain' });
  res.end('Forbidden');
};

const rejectSocket = (socket: import('stream').Duplex) => {
  socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
  socket.destroy();
};

const startDev = async (port: number, appDir: string, bindHost: string): Promise<IStartResult> => {
  const app = next({ dev: true, dir: appDir });
  const handle = app.getRequestHandler();

  await app.prepare();

  const upgrade = app.getUpgradeHandler();
  const server = createServer(createDevRequestHandler(async (req, res) => {
    if (!isRequestAllowed(req.socket.remoteAddress)) {
      rejectRequest(res);
      return;
    }
    if (await tryRemoteHttpProxy(req, res, port)) return;
    return handle(req, res);
  }, (err) => log.error({ err }, 'Development HTTP request failed')));

  const wsServers = createWsServers();

  server.on('upgrade', withUpgradeGuard(async (request, socket, head) => {
    if (!isRequestAllowed(request.socket.remoteAddress)) {
      rejectSocket(socket);
      return;
    }
    const url = new URL(request.url ?? '', `http://localhost:${port}`);
    const pathname = stripBase(url.pathname);

    if (pathname.startsWith('/_next/')) {
      upgrade(request, socket, head);
      return;
    }

    if (NO_AUTH_WS_PATHS.has(pathname)) {
      handleWsUpgrade(wsServers, request, socket, head, port);
      return;
    }

    const authenticated = await verifyRequestAuth(request);
    if (!authenticated) {
      socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
      socket.destroy();
      return;
    }

    const remoteNode = isRemoteProxyWsPath(pathname) ? await resolveRemoteNode(request) : null;
    if (remoteNode) {
      proxyRemoteWebSocket(request, socket, head, remoteNode);
      return;
    }

    if (WS_PATHS.has(pathname)) {
      handleWsUpgrade(wsServers, request, socket, head, port);
    } else {
      upgrade(request, socket, head);
    }
  }));

  const shutdown = async () => {
    await getScheduledTaskScheduler().stop();
    releaseLock();
    await removePortFile();
    server.close();
    await shutdownWs();
  };

  const exitGracefully = async () => {
    await shutdown();
    process.exit(0);
  };
  process.on('SIGTERM', exitGracefully);
  process.on('SIGINT', exitGracefully);

  const actualPort = await listenWithFallback(server, port, bindHost);
  return { port: actualPort, shutdown };
};

const startProd = async (port: number, appDir: string, bindHost: string): Promise<IStartResult> => {
  const internalPort = await getFreePort();

  const savedPort = process.env.PORT;
  process.env.PORT = String(internalPort);
  process.env.HOSTNAME = '127.0.0.1';

  const standaloneDir = process.env.__PMUX_APP_DIR_UNPACKED || appDir;
  const standalonePath = path.join(standaloneDir, '.next', 'standalone', 'server.js');
  require(standalonePath); // eslint-disable-line @typescript-eslint/no-require-imports

  process.env.PORT = savedPort;

  await waitForPort(internalPort);

  const server = createServer(async (req, res) => {
    try {
      if (!isRequestAllowed(req.socket.remoteAddress)) {
        rejectRequest(res);
        return;
      }
      if (await tryRemoteHttpProxy(req, res, port)) return;
      proxyRequest(req, res, internalPort);
    } catch (error) {
      log.error({ err: error }, 'Production HTTP request failed');
      if (res.destroyed || res.writableEnded) return;
      if (res.headersSent) {
        res.destroy();
        return;
      }
      res.writeHead(500, { 'Content-Type': 'text/plain' });
      res.end('Internal Server Error');
    }
  });

  const wsServers = createWsServers();

  server.on('upgrade', withUpgradeGuard(async (request, socket, head) => {
    if (!isRequestAllowed(request.socket.remoteAddress)) {
      rejectSocket(socket);
      return;
    }
    const url = new URL(request.url ?? '', `http://localhost:${port}`);
    const pathname = stripBase(url.pathname);

    if (NO_AUTH_WS_PATHS.has(pathname)) {
      handleWsUpgrade(wsServers, request, socket, head, port);
      return;
    }

    const authenticated = await verifyRequestAuth(request);
    if (!authenticated) {
      socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
      socket.destroy();
      return;
    }

    const remoteNode = isRemoteProxyWsPath(pathname) ? await resolveRemoteNode(request) : null;
    if (remoteNode) {
      proxyRemoteWebSocket(request, socket, head, remoteNode);
      return;
    }

    if (WS_PATHS.has(pathname)) {
      handleWsUpgrade(wsServers, request, socket, head, port);
    } else {
      proxyUpgrade(request, socket, head, internalPort);
    }
  }));

  const shutdown = async () => {
    await getScheduledTaskScheduler().stop();
    releaseLock();
    await removePortFile();
    server.close();
    await shutdownWs();
  };

  const exitGracefully = async () => {
    await shutdown();
    process.exit(0);
  };
  process.on('SIGTERM', exitGracefully);
  process.on('SIGINT', exitGracefully);

  const actualPort = await listenWithFallback(server, port, bindHost);
  return { port: actualPort, shutdown };
};

export const DEFAULT_PORT = 8022;



export const start = async (opts?: IStartOptions): Promise<IStartResult> => {
  const port = opts?.port ?? parseInt(process.env.PORT || String(DEFAULT_PORT), 10);
  const appDir = process.env.__PMUX_APP_DIR || process.cwd();

  await acquireLock(port);
  registerLockCleanup();

  await Promise.all([initConfigStore(), initShellPath()]);

  const credentials = await initAuthCredentials();
  if (credentials) {
    process.env.AUTH_PASSWORD = credentials.password;
    process.env.NEXTAUTH_SECRET = credentials.secret;
  }

  await scanSessions();
  await applyConfig();
  await initWorkspaceStore();
  await getStatusManager().init();

  const envHost = process.env.HOST?.trim();
  const configData = await getConfig();
  initAccessFilter(envHost, configData.networkAccess);
  const accessSpec = getCurrentSpec();
  const bindPlan = resolveBindPlan(accessSpec);
  setBoundHost(bindPlan.host);

  const result = dev
    ? await startDev(port, appDir, bindPlan.host)
    : await startProd(port, appDir, bindPlan.host);

  process.env.PORT = String(result.port);

  const hookResult = await ensureHookSettings(result.port);
  if (hookResult.codexHookInstallFailed) {
    enqueueSystemToast({
      type: 'system-toast',
      key: 'codexHookInstallFailed',
      variant: 'warning',
      message: 'Codex hook 설치 실패. codex 상태가 정확하지 않을 수 있습니다.',
      durationMs: 8000,
    });
  }
  getCliToken();
  initAppUpdates();
  const { workspaces } = await getWorkspaces();
  await writeAllWorkspacePrompts(workspaces);
  // Codex launchers fetch arguments from this server and read the published port/token.
  await autoResumeOnStartup();
  await getScheduledTaskScheduler().start();

  startIdleTabReclamation();
  cleanupExpiredUploads()
    .then((r) => {
      if (r.deleted > 0) log.info(`uploads cleanup: removed ${r.deleted} files (${r.freedBytes} bytes)`);
    })
    .catch((err) => log.warn(`uploads cleanup failed: ${err instanceof Error ? err.message : err}`));

  cleanupOrphanSessionStats().catch((err) =>
    log.warn(`session-stats cleanup failed: ${err instanceof Error ? err.message : err}`),
  );

  const mode = dev ? 'development' : process.env.NODE_ENV;
  const urls = listInterfaceIps(accessSpec, result.port);
  console.log('');
  console.log(`  \x1b[1m\x1b[35m⚡ purplemux-improved\x1b[0m  \x1b[2mv${pkg.version}\x1b[0m`);
  console.log(`  \x1b[2m➜\x1b[0m  Available on:`);
  for (const url of urls) {
    console.log(`       \x1b[36m${url}\x1b[0m`);
  }
  if (envHost) {
    console.log(`  \x1b[2m➜\x1b[0m  Access: \x1b[33mHOST=${envHost}\x1b[0m`);
  }
  console.log(`  \x1b[2m➜\x1b[0m  Mode:   \x1b[33m${mode}\x1b[0m`);
  const authStatus = !credentials
    ? `\x1b[33mwaiting for onboarding\x1b[0m \x1b[2m(${urls[0]}${BASE_PATH}/login)\x1b[0m`
    : credentials.init
      ? `\x1b[33minit password\x1b[0m \x1b[2m(onboarding required)\x1b[0m`
      : `\x1b[32mconfigured\x1b[0m`;
  console.log(`  \x1b[2m➜\x1b[0m  Auth:   ${authStatus}`);
  console.log('');

  process.send?.({ type: 'purplemux:ready', version: pkg.version, port: result.port });
  return result;
};

if (!process.env.__PMUX_ELECTRON) {
  start();
}
