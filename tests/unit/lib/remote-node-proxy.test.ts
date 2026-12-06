import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/logger', () => ({
  createLogger: () => ({ warn: vi.fn(), info: vi.fn(), debug: vi.fn(), error: vi.fn() }),
}));

import { proxyRemoteHttp } from '@/lib/remote-node-proxy';
import type { IRemoteNode } from '@/lib/remote-node-protocol';

interface IRecorded {
  method?: string;
  url?: string;
  headers: IncomingMessage['headers'];
  body: string;
}

const recorded: IRecorded[] = [];
let upstream: Server;
let gateway: Server;
let upstreamPort = 0;
let gatewayPort = 0;
let upstreamStatus = 200;
let upstreamHeaders: Record<string, string> = {};

const node = (): IRemoteNode => ({
  id: 'node_abcdefgh1234',
  name: 'Home',
  baseUrl: `http://127.0.0.1:${upstreamPort}`,
  token: 'remote-secret',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
});

beforeAll(async () => {
  upstream = createServer((req: IncomingMessage, res: ServerResponse) => {
    const chunks: Buffer[] = [];
    req.on('data', (chunk) => chunks.push(chunk as Buffer));
    req.on('end', () => {
      recorded.push({
        method: req.method,
        url: req.url,
        headers: req.headers,
        body: Buffer.concat(chunks).toString('utf-8'),
      });
      res.writeHead(upstreamStatus, { 'content-type': 'application/json', ...upstreamHeaders });
      res.end(JSON.stringify({ ok: true }));
    });
  });
  await new Promise<void>((resolve) => upstream.listen(0, '127.0.0.1', resolve));
  upstreamPort = (upstream.address() as { port: number }).port;

  gateway = createServer((req, res) => proxyRemoteHttp(req, res, node()));
  await new Promise<void>((resolve) => gateway.listen(0, '127.0.0.1', resolve));
  gatewayPort = (gateway.address() as { port: number }).port;
});

beforeEach(() => {
  recorded.length = 0;
  upstreamStatus = 200;
  upstreamHeaders = {};
});

afterAll(async () => {
  await new Promise<void>((resolve) => gateway.close(() => resolve()));
  await new Promise<void>((resolve) => upstream.close(() => resolve()));
});

const gatewayUrl = (path: string) => `http://127.0.0.1:${gatewayPort}${path}`;

describe('remote http proxy', () => {
  it('injects the node token and never forwards the browser cookie or host', async () => {
    const response = await fetch(gatewayUrl('/api/workspace?a=1'), {
      method: 'POST',
      headers: {
        cookie: 'session-token=local-session; pmux-node=node_abcdefgh1234',
        'x-pmux-token': 'local-token',
        'content-type': 'application/json',
      },
      body: JSON.stringify({ hello: 'world' }),
    });

    expect(response.status).toBe(200);
    const received = recorded[0];
    expect(received.url).toBe('/api/workspace?a=1');
    expect(received.method).toBe('POST');
    expect(received.body).toBe('{"hello":"world"}');
    expect(received.headers['x-pmux-token']).toBe('remote-secret');
    expect(received.headers.cookie).toBeUndefined();
    expect(received.headers.host).toBe(`127.0.0.1:${upstreamPort}`);
  });

  it('drops the upstream set-cookie header', async () => {
    upstreamHeaders = { 'set-cookie': 'session-token=stolen; Path=/' };
    const response = await fetch(gatewayUrl('/api/config'));
    expect(response.headers.get('set-cookie')).toBeNull();
    expect(await response.json()).toEqual({ ok: true });
  });

  it('maps upstream 401/403 to a node auth failure without touching the local session', async () => {
    upstreamStatus = 401;
    const response = await fetch(gatewayUrl('/api/config'));
    expect(response.status).toBe(502);
    expect(await response.json()).toMatchObject({ code: 'NODE_AUTH_FAILED' });
  });

  it('rejects paths outside the api namespace', async () => {
    const response = await fetch(gatewayUrl('/index.html'));
    expect(response.status).toBe(502);
    expect(await response.json()).toMatchObject({ code: 'NODE_BAD_RESPONSE' });
    expect(recorded).toHaveLength(0);
  });

  it('reports an unreachable node when the upstream is closed', async () => {
    const closedPort = upstreamPort;
    upstreamPort = 1;
    const response = await fetch(gatewayUrl('/api/config'));
    upstreamPort = closedPort;
    expect(response.status).toBe(502);
    expect((await response.json()).code).toBe('NODE_UNREACHABLE');
  });
});
