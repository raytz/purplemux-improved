import http, { type IncomingMessage, type ServerResponse } from 'http';
import https from 'https';
import type { TLSSocket } from 'tls';
import { pipeline, type Duplex } from 'stream';
import { WebSocket, WebSocketServer } from 'ws';
import { withoutBase } from '@/lib/base-path';
import { createLogger } from '@/lib/logger';
import {
  NODE_ERROR_STATUS,
  canonicalizeApiPath,
  isRemoteProxyPath,
  isRemoteProxyWsPath,
  markRemoteConfig,
  nodeError,
  type INodeError,
  type IRemoteNode,
} from '@/lib/remote-node-protocol';

const log = createLogger('remote-proxy');

const CONNECT_TIMEOUT_MS = 5000;
// Long report/LLM endpoints stream no bytes until completion and would fail in
// remote mode while succeeding locally; local mode has no response cap at all.
const RESPONSE_IDLE_TIMEOUT_MS = 600_000;
const WS_CONNECT_TIMEOUT_MS = 5000;
const MAX_CLOSE_REASON_BYTES = 100;
const MAX_PENDING_MESSAGES = 64;
const MAX_PENDING_BYTES = 8 * 1024 * 1024;
// The local terminal/sync/timeline/status servers cap buffered frames at 1 MiB;
// the proxy has no way to pause the remote producer, so it closes instead.
const WS_FORWARD_BUFFER_LIMIT = 1024 * 1024;
const WS_PING_INTERVAL_MS = 30_000;
const MAX_CONFIG_RESPONSE_BYTES = 1024 * 1024;
const MAX_AUTH_BODY_BYTES = 64 * 1024;
const NODE_FAILURE_CLOSE_CODE = 4001;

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

// RFC 7230 §6.1: headers named in `Connection:` are hop-by-hop as well and must
// not be forwarded — a non-browser client could otherwise smuggle headers
// through the proxy next to the node token.
const connectionNamedHeaders = (headers: IncomingMessage['headers']): Set<string> => {
  const names = new Set<string>();
  const values = headers['connection'];
  const list = Array.isArray(values) ? values : values ? [values] : [];
  for (const value of list) {
    for (const token of value.split(',')) {
      const name = token.trim().toLowerCase();
      if (name) names.add(name);
    }
  }
  return names;
};

const filterRequestHeaders = (
  headers: IncomingMessage['headers'],
  token: string,
): http.OutgoingHttpHeaders => {
  const hopByHop = new Set([...HOP_BY_HOP_HEADERS, ...connectionNamedHeaders(headers)]);
  const result: http.OutgoingHttpHeaders = {};
  for (const [key, value] of Object.entries(headers)) {
    if (value === undefined) continue;
    const lower = key.toLowerCase();
    if (lower === 'host' || lower === 'cookie' || lower === 'x-pmux-token') continue;
    if (hopByHop.has(lower) || lower.startsWith('proxy-')) continue;
    result[key] = value;
  }
  result['x-pmux-token'] = token;
  return result;
};

const applyResponseHeaders = (
  proxyRes: http.IncomingMessage,
  res: ServerResponse,
): void => {
  const hopByHop = new Set([...HOP_BY_HOP_HEADERS, ...connectionNamedHeaders(proxyRes.headers)]);
  for (const [key, value] of Object.entries(proxyRes.headers)) {
    if (value === undefined) continue;
    const lower = key.toLowerCase();
    if (lower === 'set-cookie' || lower === 'www-authenticate' || hopByHop.has(lower) || lower.startsWith('proxy-')) continue;
    res.setHeader(key, value);
  }
};

const isTimeoutError = (error: NodeJS.ErrnoException): boolean =>
  error.code === 'ETIMEDOUT' || error.message.toLowerCase().includes('timeout');

const isAccessFilterRejection = (response: http.IncomingMessage): boolean =>
  response.statusCode === 403
  && String(response.headers['content-type'] ?? '').toLowerCase().startsWith('text/plain');

// B uses JSON 403 for non-auth failures too (transcript permissions, path
// checks, cross-site guards). Only an explicit auth failure may become
// NODE_AUTH_FAILED; everything else keeps its real status and message.
const isAuthFailureBody = (body: string): boolean => {
  try {
    const parsed = JSON.parse(body) as { error?: unknown; code?: unknown };
    return parsed.error === 'Unauthorized' || parsed.error === 'Forbidden' || parsed.code === 'NODE_AUTH_FAILED';
  } catch {
    return false;
  }
};

const requestHostname = (url: URL): string =>
  url.hostname.startsWith('[') && url.hostname.endsWith(']')
    ? url.hostname.slice(1, -1)
    : url.hostname;

// A request-target can arrive in absolute form (`GET http://host/api/...`); only its
// path and query may influence the upstream URL, never the host.
const resolveRemoteTarget = (baseUrl: string, requestUrl: string | undefined): URL | null => {
  try {
    const parsed = new URL(requestUrl ?? '/', 'http://localhost');
    const canonical = canonicalizeApiPath(withoutBase(parsed.pathname));
    if (!canonical) return null;
    return new URL(`${canonical}${parsed.search}`, baseUrl);
  } catch {
    return null;
  }
};

// `GET /api/config` returns the node's public config, `PATCH /api/config` answers
// with an { ok, config } envelope. Both must keep their shape while the config
// itself is reduced to appearance settings.
const projectConfigBody = (body: unknown): unknown => {
  if (body && typeof body === 'object' && !Array.isArray(body) && 'config' in body) {
    const source = body as Record<string, unknown>;
    return { ...source, config: markRemoteConfig(source.config) };
  }
  return markRemoteConfig(body);
};

const projectConfigResponse = (
  proxyRes: http.IncomingMessage,
  res: ServerResponse,
  node: IRemoteNode,
  target: URL,
): void => {
  const chunks: Buffer[] = [];
  let size = 0;
  proxyRes.on('data', (chunk: Buffer) => {
    size += chunk.length;
    if (size > MAX_CONFIG_RESPONSE_BYTES) {
      log.warn(`config response too large for node ${node.id} ${target.pathname}`);
      proxyRes.destroy();
      sendNodeError(res, nodeError('NODE_BAD_RESPONSE', 'Remote node returned an oversized config'));
      return;
    }
    chunks.push(chunk);
  });
  proxyRes.on('error', (error) => {
    log.warn(`config response stream failed for node ${node.id} ${target.pathname}: ${error.message}`);
    if (!res.destroyed) res.destroy();
  });
  proxyRes.on('end', () => {
    let body: unknown;
    try {
      body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    } catch {
      sendNodeError(res, nodeError('NODE_BAD_RESPONSE', 'Remote node returned invalid config JSON'));
      return;
    }
    const serialized = JSON.stringify(projectConfigBody(body));
    applyResponseHeaders(proxyRes, res);
    res.removeHeader('content-length');
    res.removeHeader('content-encoding');
    res.removeHeader('etag');
    res.removeHeader('last-modified');
    res.setHeader('content-length', Buffer.byteLength(serialized));
    res.writeHead(proxyRes.statusCode ?? 502);
    res.end(serialized);
  });
};

const projectSyncMessage = (data: WebSocket.RawData, isBinary: boolean): WebSocket.RawData => {
  if (isBinary) return data;
  try {
    const message = JSON.parse(data.toString()) as Record<string, unknown>;
    if (message.type !== 'config') return data;
    return Buffer.from(JSON.stringify({ ...message, config: markRemoteConfig(message.config) }));
  } catch {
    return data;
  }
};

export const proxyRemoteHttp = (
  req: IncomingMessage,
  res: ServerResponse,
  node: IRemoteNode,
): void => {
  const target = resolveRemoteTarget(node.baseUrl, req.url);
  if (!target || !isRemoteProxyPath(target.pathname)) {
    sendNodeError(res, nodeError('NODE_BAD_RESPONSE', 'Invalid remote API path'));
    return;
  }

  const transport = target.protocol === 'https:' ? https : http;
  let proxyReq: http.ClientRequest;
  const headers = filterRequestHeaders(req.headers, node.token);
  if (target.pathname === '/api/config') headers['accept-encoding'] = 'identity';
  try {
    proxyReq = transport.request({
      protocol: target.protocol,
      hostname: requestHostname(target),
      port: target.port || (target.protocol === 'https:' ? 443 : 80),
      path: `${target.pathname}${target.search}`,
      method: req.method,
      headers,
    });
  } catch (error) {
    log.warn(`cannot create proxy request for node ${node.id}: ${error instanceof Error ? error.message : String(error)}`);
    sendNodeError(res, nodeError('NODE_BAD_RESPONSE', 'Remote node token is not a valid HTTP header value'));
    return;
  }

  proxyReq.on('socket', (socket) => {
    let phase: 'connect' | 'response' = 'connect';
    const isHttps = target.protocol === 'https:';
    const connectEvent = isHttps ? 'secureConnect' : 'connect';
    const onTimeout = () => {
      proxyReq.destroy(new Error(phase === 'connect' ? 'remote connect timeout' : 'remote response timeout'));
    };
    const useIdleTimeout = () => {
      phase = 'response';
      socket.setTimeout(RESPONSE_IDLE_TIMEOUT_MS);
    };
    socket.setTimeout(CONNECT_TIMEOUT_MS);
    socket.on('timeout', onTimeout);
    const tlsSocket = socket as Partial<TLSSocket>;
    const connected = isHttps
      ? typeof tlsSocket.getProtocol === 'function' && Boolean(tlsSocket.getProtocol())
      : !socket.connecting;
    if (connected) {
      useIdleTimeout();
    } else {
      socket.once(connectEvent, useIdleTimeout);
    }
    // Keep-alive sockets are reused; remove this request's timer before the next one.
    proxyReq.once('close', () => {
      socket.removeListener('timeout', onTimeout);
      socket.removeListener(connectEvent, useIdleTimeout);
      socket.setTimeout(0);
    });
  });

  proxyReq.on('response', (proxyRes) => {
    if (isAccessFilterRejection(proxyRes)) {
      proxyRes.resume();
      log.warn(`source address rejected by node ${node.id} ${target.pathname}`);
      sendNodeError(res, nodeError('NODE_ACCESS_DENIED', 'Remote node does not allow this source address'));
      return;
    }
    if (proxyRes.statusCode === 401) {
      proxyRes.resume();
      log.warn(`auth failed for node ${node.id} ${target.pathname}`);
      sendNodeError(res, nodeError('NODE_AUTH_FAILED', 'Remote node rejected the token'));
      return;
    }
    if (proxyRes.statusCode === 403) {
      const chunks: Buffer[] = [];
      let size = 0;
      let streaming = false;
      const startStreaming = () => {
        streaming = true;
        applyResponseHeaders(proxyRes, res);
        res.writeHead(403);
        for (const buffered of chunks.splice(0)) {
          res.write(buffered);
        }
      };
      proxyRes.on('data', (chunk: Buffer) => {
        if (streaming) {
          if (!res.destroyed) res.write(chunk);
          return;
        }
        size += chunk.length;
        chunks.push(chunk);
        if (size > MAX_AUTH_BODY_BYTES) startStreaming();
      });
      proxyRes.on('end', () => {
        if (streaming) {
          if (!res.destroyed) res.end();
          return;
        }
        const body = Buffer.concat(chunks);
        if (isAuthFailureBody(body.toString('utf8'))) {
          log.warn(`auth failed for node ${node.id} ${target.pathname}`);
          sendNodeError(res, nodeError('NODE_AUTH_FAILED', 'Remote node rejected the token'));
          return;
        }
        applyResponseHeaders(proxyRes, res);
        res.writeHead(403);
        res.end(body);
      });
      proxyRes.on('error', () => {
        if (!res.destroyed) res.destroy();
      });
      return;
    }
    if (proxyRes.statusCode && proxyRes.statusCode >= 300 && proxyRes.statusCode < 400 && proxyRes.statusCode !== 304) {
      proxyRes.resume();
      log.warn(`redirect from node ${node.id} ${target.pathname}: ${proxyRes.statusCode}`);
      sendNodeError(res, nodeError('NODE_BAD_RESPONSE', 'Remote node returned a redirect'));
      return;
    }

    if (target.pathname === '/api/config' && proxyRes.statusCode === 200) {
      projectConfigResponse(proxyRes, res, node, target);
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

  proxyReq.on('error', (error: NodeJS.ErrnoException) => {
    if (res.destroyed) return;
    const timedOut = isTimeoutError(error);
    log.warn(`proxy error for node ${node.id} ${target.pathname}: ${error.message}`);
    sendNodeError(res, timedOut
      ? nodeError('NODE_TIMEOUT', 'Remote node timed out')
      : nodeError('NODE_UNREACHABLE', 'Remote node is unreachable'));
  });

  req.on('error', () => {
    proxyReq.destroy();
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
  return NODE_FAILURE_CLOSE_CODE;
};

// The close frame limit is 123 bytes. Invalid UTF-8 decodes to 3-byte replacement
// characters, so truncating by code units can still overflow it and make close() throw.
const closeReason = (reason: Buffer): string => {
  let text = '';
  let bytes = 0;
  for (const char of reason.toString()) {
    const size = Buffer.byteLength(char);
    if (bytes + size > MAX_CLOSE_REASON_BYTES) break;
    text += char;
    bytes += size;
  }
  return text;
};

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
    let pendingBytes = 0;
    const connectTimer: { current: ReturnType<typeof setTimeout> | undefined } = { current: undefined };
    const pingTimer: { current: ReturnType<typeof setInterval> | undefined } = { current: undefined };
    let remoteAlive = true;
    const finish = (code: number, reason: string) => {
      if (closed) return;
      closed = true;
      clearTimeout(connectTimer.current);
      clearInterval(pingTimer.current);
      pending.length = 0;
      pendingBytes = 0;
      if (client.readyState === WebSocket.OPEN) {
        client.close(safeCloseCode(code), reason);
      } else {
        client.terminate();
      }
    };

    let remote: WebSocket;
    try {
      remote = new WebSocket(target, {
        headers: { 'x-pmux-token': node.token },
        perMessageDeflate: false,
        handshakeTimeout: WS_CONNECT_TIMEOUT_MS,
      });
    } catch (error) {
      log.warn(`cannot create websocket for node ${node.id}: ${error instanceof Error ? error.message : String(error)}`);
      finish(NODE_FAILURE_CLOSE_CODE, 'node-bad-response');
      return;
    }

    const isSyncWs = target.pathname === '/api/sync';
    const sendSafe = (ws: WebSocket, payload: WebSocket.RawData, isBinary: boolean) => {
      ws.send(payload, { binary: isBinary }, (error) => {
        if (error && !closed) {
          remote.terminate();
          finish(NODE_FAILURE_CLOSE_CODE, 'node-unreachable');
        }
      });
    };

    connectTimer.current = setTimeout(() => {
      remote.terminate();
      finish(NODE_FAILURE_CLOSE_CODE, 'node-timeout');
    }, WS_CONNECT_TIMEOUT_MS);

    remote.on('open', () => {
      clearTimeout(connectTimer.current);
      if (closed) {
        remote.terminate();
        return;
      }
      pendingBytes = 0;
      for (const item of pending.splice(0)) {
        sendSafe(remote, item.data, item.isBinary);
      }
      // A hung remote (process stopped, VM paused) keeps the TCP socket open and
      // would freeze the browser side forever; a missed pong closes it.
      remote.on('pong', () => { remoteAlive = true; });
      pingTimer.current = setInterval(() => {
        if (closed || remote.readyState !== WebSocket.OPEN) return;
        if (!remoteAlive) {
          log.warn(`websocket ping timeout for node ${node.id} ${target.pathname}`);
          remote.terminate();
          finish(NODE_FAILURE_CLOSE_CODE, 'node-timeout');
          return;
        }
        remoteAlive = false;
        remote.ping();
      }, WS_PING_INTERVAL_MS);
      remote.on('message', (data, isBinary) => {
        if (client.readyState !== WebSocket.OPEN) return;
        if (client.bufferedAmount > WS_FORWARD_BUFFER_LIMIT) {
          log.warn(`websocket client backpressure for node ${node.id} ${target.pathname}`);
          remote.terminate();
          finish(NODE_FAILURE_CLOSE_CODE, 'node-backpressure');
          return;
        }
        const payload = isSyncWs ? projectSyncMessage(data, isBinary) : data;
        sendSafe(client, payload, isBinary);
      });
    });

    remote.on('unexpected-response', (_req, response) => {
      clearTimeout(connectTimer.current);
      response.resume();
      const status = response.statusCode;
      const reason = status === 401 ? 'node-auth-failed' : status === 403 ? 'node-access-denied' : 'node-bad-response';
      log.warn(`websocket rejected by node ${node.id} ${target.pathname}: ${status}`);
      finish(NODE_FAILURE_CLOSE_CODE, reason);
      remote.terminate();
    });

    remote.on('close', (code, reason) => {
      clearTimeout(connectTimer.current);
      clearInterval(pingTimer.current);
      if (closed) return;
      closed = true;
      const mappedCode = safeCloseCode(code);
      const text = closeReason(reason);
      const finalReason = mappedCode === NODE_FAILURE_CLOSE_CODE ? (text || 'node-closed') : text;
      if (client.readyState === WebSocket.OPEN) {
        client.close(mappedCode, finalReason);
      } else {
        client.terminate();
      }
    });

    remote.on('error', (error) => {
      clearTimeout(connectTimer.current);
      clearInterval(pingTimer.current);
      if (closed) return;
      log.warn(`websocket error for node ${node.id} ${target.pathname}: ${error.message}`);
      closed = true;
      if (client.readyState === WebSocket.OPEN) client.close(NODE_FAILURE_CLOSE_CODE, 'node-unreachable');
      else client.terminate();
    });

    client.on('message', (data, isBinary) => {
      if (remote.readyState === WebSocket.OPEN) {
        if (remote.bufferedAmount > WS_FORWARD_BUFFER_LIMIT) {
          log.warn(`websocket upstream backpressure for node ${node.id} ${target.pathname}`);
          remote.terminate();
          finish(NODE_FAILURE_CLOSE_CODE, 'node-backpressure');
          return;
        }
        sendSafe(remote, data, isBinary);
      } else if (remote.readyState === WebSocket.CONNECTING) {
        const size = Array.isArray(data)
          ? data.reduce((sum, part) => sum + part.byteLength, 0)
          : data.byteLength;
        if (pending.length >= MAX_PENDING_MESSAGES || pendingBytes + size > MAX_PENDING_BYTES) {
          log.warn(`websocket pending buffer overflow for node ${node.id} ${target.pathname}`);
          remote.terminate();
          finish(NODE_FAILURE_CLOSE_CODE, 'node-backpressure');
          return;
        }
        pending.push({ data, isBinary });
        pendingBytes += size;
      }
    });

    client.on('close', (code, reason) => {
      closed = true;
      clearTimeout(connectTimer.current);
      clearInterval(pingTimer.current);
      pending.length = 0;
      pendingBytes = 0;
      if (remote.readyState === WebSocket.OPEN) {
        remote.close(safeCloseCode(code), closeReason(reason));
      } else {
        remote.terminate();
      }
    });

    client.on('error', () => {
      closed = true;
      clearTimeout(connectTimer.current);
      clearInterval(pingTimer.current);
      pending.length = 0;
      pendingBytes = 0;
      remote.terminate();
    });
  });
};
