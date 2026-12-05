import * as fs from 'fs';
import * as http from 'http';
import * as net from 'net';
import * as os from 'os';
import * as path from 'path';

const PORT_FILE = path.join(os.homedir(), '.purplemux', 'port');
const DEFAULT_PORT = 8022;
const PORT_BUSY_GRACE_MS = 30_000;

const delay = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * 子路径部署时健康检查接口带 basePath 前缀。依次尝试无前缀、构建产物里的前缀，
 * 以及服务端发布在 base-path 文件里的运行期前缀，避免把运行正常的实例误判为不可用。
 */
const healthPaths = (): string[] => {
  const prefixes = [''];
  const appDir = process.env.__PMUX_APP_DIR_UNPACKED || process.env.__PMUX_APP_DIR || process.cwd();
  for (const file of [
    path.join(appDir, '.next', 'standalone', '.next', 'required-server-files.json'),
    path.join(appDir, '.next', 'required-server-files.json'),
  ]) {
    try {
      const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
      const basePath = parsed?.config?.basePath;
      if (typeof basePath === 'string' && basePath && basePath !== '/') {
        const prefix = basePath.startsWith('/') ? basePath.replace(/\/+$/, '') : `/${basePath.replace(/\/+$/, '')}`;
        prefixes.push(prefix);
        break;
      }
    } catch {
      // 产物不存在：按根路径处理
    }
  }
  // 运行实例的前缀可能与构建产物不同（升级换前缀时），base-path 文件里保存的是它。
  try {
    const persisted = fs.readFileSync(path.join(os.homedir(), '.purplemux', 'base-path'), 'utf-8').trim();
    if (persisted) {
      prefixes.push(persisted.startsWith('/') ? persisted.replace(/\/+$/, '') : `/${persisted.replace(/\/+$/, '')}`);
    }
  } catch {
    // 文件不存在：没有额外候选
  }
  return [...new Set(prefixes.map((prefix) => `${prefix}/api/health`))];
};

const isPurplemuxServerHealthy = (port: number): Promise<boolean> =>
  new Promise((resolve) => {
    const paths = healthPaths();
    let settled = false;
    // 同一个请求可能先后触发 'timeout' 与 'error'（timeout 里 destroy 后），
    // 若不设标志，回退链会被推进两次而跳过中间候选。
    const settle = (healthy: boolean) => {
      if (settled) return;
      settled = true;
      resolve(healthy);
    };
    const tryPath = (index: number) => {
      if (index >= paths.length) {
        settle(false);
        return;
      }
      const req = http.get(`http://127.0.0.1:${port}${paths[index]}`, { timeout: 1500 }, (res) => {
        let body = '';
        res.on('data', (chunk: Buffer) => {
          body += chunk.toString('utf-8');
        });
        res.on('end', () => {
          try {
            const data = JSON.parse(body) as { app?: string };
            settle(data.app === 'purplemux');
          } catch {
            tryPath(index + 1);
          }
        });
      });
      req.on('error', () => {
        if (settled) return;
        tryPath(index + 1);
      });
      req.on('timeout', () => {
        if (settled) return;
        req.destroy();
        tryPath(index + 1);
      });
    };
    tryPath(0);
  });

const getExistingLocalServerPort = async (): Promise<number | null> => {
  try {
    const raw = fs.readFileSync(PORT_FILE, 'utf-8').trim();
    const port = Number(raw);
    if (!Number.isInteger(port) || port <= 0) return null;
    return (await isPurplemuxServerHealthy(port)) ? port : null;
  } catch {
    return null;
  }
};

const isPortFree = (port: number): Promise<boolean> =>
  new Promise((resolve) => {
    const probe = net.createServer();
    probe.once('error', () => resolve(false));
    probe.listen({ port, host: '127.0.0.1', exclusive: true }, () => {
      probe.close(() => resolve(true));
    });
  });

const waitForServerPort = async (port: number): Promise<void> => {
  let busySince: number | null = null;
  for (;;) {
    if (await getExistingLocalServerPort()) {
      busySince = null;
      await delay(2000);
      continue;
    }
    if (await isPortFree(port)) return;
    // purplemux 서버가 막 바인드했지만 헬스체크가 아직 안 뜨는 부팅 구간과
    // 외부 프로세스 점유를 구분하기 위한 유예 시간
    busySince ??= Date.now();
    if (Date.now() - busySince >= PORT_BUSY_GRACE_MS) {
      console.error(`[server-launcher] port ${port} is in use by another process; exiting`);
      // KeepAlive(SuccessfulExit=false)는 비정상 종료만 재시작하므로 exit 0으로 루프 차단.
      // 다음 로그인 시 RunAtLoad로 재시도한다.
      process.exit(0);
    }
    await delay(2000);
  }
};

const main = async () => {
  await waitForServerPort(parseInt(process.env.PORT || String(DEFAULT_PORT), 10));

  const appDir = process.env.__PMUX_APP_DIR || process.cwd();
  require(path.join(appDir, 'dist', 'server.js')); // eslint-disable-line @typescript-eslint/no-require-imports
};

main().catch((err) => {
  console.error('[server-launcher] failed:', err);
  process.exit(1);
});
