import { createServer, type Server } from 'node:http';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { WebSocket, WebSocketServer } from 'ws';

vi.mock('@/lib/logger', () => ({
  createLogger: () => ({ warn: vi.fn(), info: vi.fn(), debug: vi.fn(), error: vi.fn() }),
}));

import { proxyRemoteWebSocket } from '@/lib/remote-node-proxy';
import type { IRemoteNode } from '@/lib/remote-node-protocol';

let upstream: Server;
let gateway: Server;
let upstreamWss: WebSocketServer;
let upstreamPort = 0;
let gatewayPort = 0;
let rejectUpgrade = false;
let lastUpstream: WebSocket | null = null;
let lastToken: string | undefined;

const node = (): IRemoteNode => ({
  id: 'node_abcdefgh1234',
  name: 'Home',
  baseUrl: `http://127.0.0.1:${upstreamPort}`,
  token: 'remote-secret',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
});

const listen = (server: Server) => new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));

beforeAll(async () => {
  upstream = createServer();
  upstreamWss = new WebSocketServer({
    server: upstream,
    verifyClient: (_info, callback) => (rejectUpgrade ? callback(false, 401) : callback(true)),
  });
  upstreamWss.on('connection', (ws, req) => {
    lastUpstream = ws;
    lastToken = req.headers['x-pmux-token'] as string | undefined;
    ws.on('message', (data, isBinary) => ws.send(data, { binary: isBinary }));
    if (req.url?.includes('config')) {
      ws.send(JSON.stringify({
        type: 'config',
        config: { appTheme: 'dark', codexEnvironment: { ANTHROPIC_AUTH_TOKEN: 'remote-secret' } },
      }));
    }
  });
  await listen(upstream);
  upstreamPort = (upstream.address() as { port: number }).port;

  gateway = createServer();
  gateway.on('upgrade', (req, socket, head) => proxyRemoteWebSocket(req, socket, head, node()));
  await listen(gateway);
  gatewayPort = (gateway.address() as { port: number }).port;
});

beforeEach(() => {
  rejectUpgrade = false;
  lastUpstream = null;
  lastToken = undefined;
});

afterAll(async () => {
  await new Promise<void>((resolve) => upstreamWss.close(() => resolve()));
  await new Promise<void>((resolve) => gateway.close(() => resolve()));
  await new Promise<void>((resolve) => upstream.close(() => resolve()));
});

const connect = (path = '/api/terminal?session=s1') => new Promise<WebSocket>((resolve, reject) => {
  const client = new WebSocket(`ws://127.0.0.1:${gatewayPort}${path}`);
  client.once('open', () => resolve(client));
  client.once('error', reject);
});

const waitForUpstream = async (): Promise<WebSocket> => {
  for (let i = 0; i < 100 && !lastUpstream; i += 1) {
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  if (!lastUpstream) throw new Error('upstream connection was not established');
  return lastUpstream;
};

describe('remote websocket proxy', () => {
  it('injects the node token and forwards messages sent before the upstream opens', async () => {
    const client = await connect();
    const echoed = new Promise<string>((resolve) => client.once('message', (data) => resolve(data.toString())));
    client.send('attach');

    expect(await echoed).toBe('attach');
    await waitForUpstream();
    expect(lastToken).toBe('remote-secret');
    client.close();
  });

  it('closes the upstream socket when the browser disconnects', async () => {
    const client = await connect();
    const upstreamSocket = await waitForUpstream();
    const closed = new Promise<number>((resolve) => upstreamSocket.once('close', (code) => resolve(code)));

    client.close();
    expect(await closed).toBe(1000);
  });

  it('projects config sync messages before sending them to the browser', async () => {
    const client = await connect('/api/sync?config=1');
    const message = await new Promise<string>((resolve) => client.once('message', (data) => resolve(data.toString())));
    expect(JSON.parse(message)).toEqual({ type: 'config', config: { appTheme: 'dark', remote: true } });
    client.close();
  });

  it('does not rewrite config-shaped text frames on non-sync websockets', async () => {
    const client = await connect('/api/terminal?session=s1&config=1');
    const message = await new Promise<string>((resolve) => client.once('message', (data) => resolve(data.toString())));
    expect(JSON.parse(message)).toEqual({
      type: 'config',
      config: { appTheme: 'dark', codexEnvironment: { ANTHROPIC_AUTH_TOKEN: 'remote-secret' } },
    });
    client.close();
  });

  it('forwards clean upstream close code and empty reason without injecting node-closed', async () => {
    const client = await connect();
    const upstreamSocket = await waitForUpstream();
    const closed = new Promise<{ code: number; reason: string }>((resolve) => {
      client.once('close', (code, reason) => resolve({ code, reason: reason.toString() }));
    });

    upstreamSocket.close(1000);
    expect(await closed).toEqual({ code: 1000, reason: '' });
  });

  it('closes the browser socket when the upstream rejects the token', async () => {
    rejectUpgrade = true;
    const client = await connect();
    const closed = new Promise<{ code: number; reason: string }>((resolve) => {
      client.once('close', (code, reason) => resolve({ code, reason: reason.toString() }));
    });

    expect(await closed).toEqual({ code: 4001, reason: 'node-auth-failed' });
  });
});
