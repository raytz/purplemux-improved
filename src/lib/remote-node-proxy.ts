import http, { type IncomingMessage, type ServerResponse } from 'http';
import https from 'https';
import { pipeline, type Duplex } from 'stream';
import { WebSocket, WebSocketServer } from 'ws';
import { createLogger } from '@/lib/logger';
import {
  NODE_ERROR_STATUS,
  isRemoteProxyWsPath,
  nodeError,
  type INodeError,
  type IRemoteNode,
} from '@/lib/remote-node-protocol';

const log = createLogger('remote-proxy');

const CONNECT_TIMEOUT_MS = 5000;
const RESPONSE_IDLE_TIMEOUT_MS = 120_000;
const WS_CONNECT_TIMEOUT_MS = 5000;
const MAX_CLOSE_REASON = 100;

const HOP_BY_HOP_HEADERS = new Set([
  'connection',
  'keep-alive',
  'proxy-authenticate',
  'proxy-authorization',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
]);

const sendNodeError = (res: ServerResponse, error: INodeError): void => {
  if (res.headersSent || res.destroyed) {
    res.destroy();
    return;
  }
  res.writeHead(NODE_ERROR_STATUS[error.code] ?? 502, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(JSON.stringify({ error: error.message, code: error.code }));
};

const filterRequestHeaders = (
  headers: IncomingMessage['headers'],
  token: string,
): http.OutgoingHttpHeaders => {
  const result: http.OutgoingHttpHeaders = {};
  for (const [key, value] of Object.entries(headers)) {
    if (value === undefined) continue;
    const lower = key.toLowerCase();
    if (lower === 'host' || lower === 'cookie' || lower === 'x-pmux-token') continue;
    if (HOP_BY_HOP_HEADERS.has(lower)) continue;
    result[key] = value;
  }
  result['x-pmux-token'] = token;
  return result;
};

const applyResponseHeaders = (
  proxyRes: http.IncomingMessage,
  res: ServerResponse,
): void => {
  for (const [key, value] of Object.entries(proxyRes.headers)) {
    if (value === undefined) continue;
    const lower = key.toLowerCase();
    if (lower === 'set-cookie' || lower === 'www-authenticate' || HOP_BY_HOP_HEADERS.has(lower)) continue;
    res.setHeader(key, value);
  }
};

const isTimeoutMessage = (message: string): boolean => message.includes('timeout');

// A request-target can arrive in absolute form (`GET http://host/api/...`); only its
// path and query may influence the upstream URL, never the host.
const resolveRemoteTarget = (baseUrl: string, requestUrl: string | undefined): URL | null => {
  try {
    const parsed = new URL(requestUrl ?? '/', 'http://localhost');
    return new URL(`${parsed.pathname}${parsed.search}`, baseUrl);
  } catch {
    return null;
  }
};

export const proxyRemoteHttp = (
  req: IncomingMessage,
  res: ServerResponse,
  node: IRemoteNode,
): void => {
  const target = resolveRemoteTarget(node.baseUrl, req.url);
  if (!target || !target.pathname.startsWith('/api/')) {
    sendNodeError(res, nodeError('NODE_BAD_RESPONSE', 'Invalid remote API path'));
    return;
  }

  const transport = target.protocol === 'https:' ? https : http;
  const proxyReq = transport.request({
    protocol: target.protocol,
    hostname: target.hostname,
    port: target.port || (target.protocol === 'https:' ? 443 : 80),
    path: `${target.pathname}${target.search}`,
    method: req.method,
    headers: filterRequestHeaders(req.headers, node.token),
  });

  proxyReq.on('socket', (socket) => {
    const armIdleTimeout = () => {
      socket.setTimeout(RESPONSE_IDLE_TIMEOUT_MS, () => {
        proxyReq.destroy(new Error('remote response timeout'));
      });
    };
    if (socket.connecting) {
      socket.setTimeout(CONNECT_TIMEOUT_MS, () => {
        proxyReq.destroy(new Error('remote connect timeout'));
      });
      socket.once('connect', armIdleTimeout);
    } else {
      armIdleTimeout();
    }
  });

  proxyReq.on('response', (proxyRes) => {
    if (proxyRes.statusCode === 401 || proxyRes.statusCode === 403) {
      proxyRes.resume();
      log.warn(`auth failed for node ${node.id} ${target.pathname}`);
      sendNodeError(res, nodeError('NODE_AUTH_FAILED', 'Remote node rejected the token'));
      return;
    }
    if (proxyRes.statusCode && proxyRes.statusCode >= 300 && proxyRes.statusCode < 400) {
      proxyRes.resume();
      log.warn(`redirect from node ${node.id} ${target.pathname}: ${proxyRes.statusCode}`);
      sendNodeError(res, nodeError('NODE_BAD_RESPONSE', 'Remote node returned a redirect'));
      return;
    }

    applyResponseHeaders(proxyRes, res);
    res.writeHead(proxyRes.statusCode ?? 502);
    pipeline(proxyRes, res, (error) => {
      if (!error) return;
      log.warn(`response stream failed for node ${node.id} ${target.pathname}: ${error.message}`);
      if (!res.destroyed) res.destroy();
    });
  });

  proxyReq.on('error', (error) => {
    if (res.destroyed) return;
    const timedOut = isTimeoutMessage(error.message);
    log.warn(`proxy error for node ${node.id} ${target.pathname}: ${error.message}`);
    sendNodeError(res, timedOut
      ? nodeError('NODE_TIMEOUT', 'Remote node timed out')
      : nodeError('NODE_UNREACHABLE', 'Remote node is unreachable'));
  });

  res.on('close', () => {
    if (!res.writableEnded) proxyReq.destroy();
  });

  req.pipe(proxyReq);
};

const remoteWss = new WebSocketServer({ noServer: true });

const RESERVED_CLOSE_CODES = new Set([1004, 1005, 1006, 1015]);

const safeCloseCode = (code: number): number => {
  if (code === 1005) return 1000;
  if (code >= 3000 && code <= 4999) return code;
  if (code >= 1000 && code <= 1014 && !RESERVED_CLOSE_CODES.has(code)) return code;
  return 1011;
};

const closeReason = (reason: Buffer): string =>
  reason.toString().slice(0, MAX_CLOSE_REASON);

export const proxyRemoteWebSocket = (
  request: IncomingMessage,
  socket: Duplex,
  head: Buffer,
  node: IRemoteNode,
): void => {
  const target = resolveRemoteTarget(node.baseUrl, request.url);
  if (!target || !isRemoteProxyWsPath(target.pathname)) {
    socket.write('HTTP/1.1 400 Bad Request\r\n\r\n');
    socket.destroy();
    return;
  }
  target.protocol = target.protocol === 'https:' ? 'wss:' : 'ws:';

  remoteWss.handleUpgrade(request, socket, head, (client) => {
    let closed = false;
    const pending: Array<{ data: WebSocket.RawData; isBinary: boolean }> = [];
    const connectTimer: { current: ReturnType<typeof setTimeout> | undefined } = { current: undefined };
    const finish = (code: number, reason: string) => {
      if (closed) return;
      closed = true;
      clearTimeout(connectTimer.current);
      pending.length = 0;
      if (client.readyState === WebSocket.OPEN) {
        client.close(safeCloseCode(code), reason);
      } else {
        client.terminate();
      }
    };

    const remote = new WebSocket(target, {
      headers: { 'x-pmux-token': node.token },
      perMessageDeflate: false,
      handshakeTimeout: WS_CONNECT_TIMEOUT_MS,
    });

    connectTimer.current = setTimeout(() => {
      remote.terminate();
      finish(1011, 'node-timeout');
    }, WS_CONNECT_TIMEOUT_MS);

    remote.on('open', () => {
      clearTimeout(connectTimer.current);
      for (const item of pending.splice(0)) {
        remote.send(item.data, { binary: item.isBinary });
      }
      remote.on('message', (data, isBinary) => {
        if (client.readyState === WebSocket.OPEN) {
          client.send(data, { binary: isBinary });
        }
      });
    });

    remote.on('unexpected-response', (_req, response) => {
      clearTimeout(connectTimer.current);
      response.resume();
      const authFailed = response.statusCode === 401 || response.statusCode === 403;
      log.warn(`websocket rejected by node ${node.id} ${target.pathname}: ${response.statusCode}`);
      finish(1011, authFailed ? 'node-auth-failed' : 'node-bad-response');
    });

    remote.on('close', (code, reason) => {
      clearTimeout(connectTimer.current);
      if (closed) return;
      closed = true;
      const text = closeReason(reason);
      if (client.readyState === WebSocket.OPEN) {
        client.close(safeCloseCode(code), text || 'node-closed');
      } else {
        client.terminate();
      }
    });

    remote.on('error', (error) => {
      clearTimeout(connectTimer.current);
      log.warn(`websocket error for node ${node.id} ${target.pathname}: ${error.message}`);
      if (!closed) {
        closed = true;
        if (client.readyState === WebSocket.OPEN) client.close(1011, 'node-unreachable');
        else client.terminate();
      }
    });

    client.on('message', (data, isBinary) => {
      if (remote.readyState === WebSocket.OPEN) {
        remote.send(data, { binary: isBinary });
      } else if (remote.readyState === WebSocket.CONNECTING && pending.length < 64) {
        pending.push({ data, isBinary });
      }
    });

    client.on('close', (code, reason) => {
      clearTimeout(connectTimer.current);
      if (remote.readyState === WebSocket.OPEN || remote.readyState === WebSocket.CONNECTING) {
        remote.close(safeCloseCode(code), closeReason(reason));
      } else {
        remote.terminate();
      }
    });

    client.on('error', () => {
      clearTimeout(connectTimer.current);
      remote.terminate();
    });
  });
};
