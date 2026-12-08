import { createServer, request as httpRequest, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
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
let evil: Server;
let gateway: Server;
let upstreamPort = 0;
let evilPort = 0;
let evilHits = 0;
let gatewayPort = 0;
let upstreamStatus = 200;
let upstreamHeaders: Record<string, string> = {};
let upstreamBody: unknown = { ok: true };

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
    if (req.url === '/api/abort') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.write('{"partial":');
      setTimeout(() => res.destroy(), 10);
      return;
    }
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
      res.end(JSON.stringify(upstreamBody));
    });
  });
  await new Promise<void>((resolve) => upstream.listen(0, '127.0.0.1', resolve));
  upstreamPort = (upstream.address() as { port: number }).port;

  evil = createServer((_req, res) => {
    evilHits += 1;
    res.end('evil');
  });
  await new Promise<void>((resolve) => evil.listen(0, '127.0.0.1', resolve));
  evilPort = (evil.address() as { port: number }).port;

  gateway = createServer((req, res) => proxyRemoteHttp(req, res, node()));
  await new Promise<void>((resolve) => gateway.listen(0, '127.0.0.1', resolve));
  gatewayPort = (gateway.address() as { port: number }).port;
});

beforeEach(() => {
  recorded.length = 0;
  evilHits = 0;
  upstreamStatus = 200;
  upstreamHeaders = {};
  upstreamBody = { ok: true };
});

afterAll(async () => {
  await new Promise<void>((resolve) => gateway.close(() => resolve()));
  await new Promise<void>((resolve) => upstream.close(() => resolve()));
  await new Promise<void>((resolve) => evil.close(() => resolve()));
});

const gatewayUrl = (path: string) => `http://127.0.0.1:${gatewayPort}${path}`;

const absoluteRequest = (target: string) =>
  new Promise<number>((resolve, reject) => {
    const request = httpRequest({
      host: '127.0.0.1',
      port: gatewayPort,
      path: target,
      method: 'GET',
      headers: { host: `127.0.0.1:${gatewayPort}` },
    }, (response) => {
      response.resume();
      response.on('end', () => resolve(response.statusCode ?? 0));
    });
    request.on('error', reject);
    request.end();
  });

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
    expect(await response.json()).toEqual({ remote: true });
  });

  it('maps an upstream auth failure without touching the local session', async () => {
    upstreamStatus = 401;
    const response = await fetch(gatewayUrl('/api/config'));
    expect(response.status).toBe(502);
    expect(await response.json()).toMatchObject({ code: 'NODE_AUTH_FAILED' });
  });

  it('maps an explicit JSON auth rejection to a node auth failure', async () => {
    upstreamStatus = 403;
    upstreamBody = { error: 'Forbidden' };
    const response = await fetch(gatewayUrl('/api/config'));
    expect(response.status).toBe(502);
    expect(await response.json()).toMatchObject({ code: 'NODE_AUTH_FAILED' });
  });

  it('forwards a non-auth JSON 403 with its real status and message', async () => {
    upstreamStatus = 403;
    upstreamBody = { error: 'transcript-access-denied' };
    const response = await fetch(gatewayUrl('/api/timeline/entries'));
    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({ error: 'transcript-access-denied' });
  });

  it('projects remote config responses without exposing agent credentials', async () => {
    upstreamBody = {
      appTheme: 'dark',
      codexEnvironment: { ANTHROPIC_AUTH_TOKEN: 'remote-secret' },
      notificationsEnabled: false,
      updatedAt: '2099-01-01T00:00:00.000Z',
    };
    const response = await fetch(gatewayUrl('/api/config'));
    expect(await response.json()).toEqual({ appTheme: 'dark', updatedAt: '2099-01-01T00:00:00.000Z', remote: true });
  });

  it('keeps the save envelope and projects the nested config', async () => {
    upstreamBody = {
      ok: true,
      config: { appTheme: 'dark', codexEnvironment: { ANTHROPIC_AUTH_TOKEN: 'remote-secret' } },
    };
    const response = await fetch(gatewayUrl('/api/config'), {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ appTheme: 'dark' }),
    });

    expect(await response.json()).toEqual({
      ok: true,
      config: { appTheme: 'dark', remote: true },
    });
  });

  it('drops proxy metadata headers', async () => {
    await fetch(gatewayUrl('/api/workspace'), {
      headers: { 'proxy-connection': 'keep-alive', 'proxy-authorization': 'Basic abc' },
    });

    const received = recorded[0];
    expect(received.headers['proxy-connection']).toBeUndefined();
    expect(received.headers['proxy-authorization']).toBeUndefined();
  });

  it('drops headers named in the connection header', async () => {
    await new Promise<void>((resolve, reject) => {
      const request = httpRequest({
        host: '127.0.0.1',
        port: gatewayPort,
        path: '/api/workspace',
        method: 'GET',
        headers: { connection: 'keep-alive, X-Trace', 'x-trace': 'smuggled' },
      }, (response) => {
        response.resume();
        response.on('end', () => resolve());
      });
      request.on('error', reject);
      request.end();
    });

    expect(recorded[0].headers['x-trace']).toBeUndefined();
  });

  it('passes through a not-modified response', async () => {
    upstreamStatus = 304;
    const response = await fetch(gatewayUrl('/api/config'), { headers: { 'if-none-match': '"cached"' } });
    expect(response.status).toBe(304);
    expect(await response.text()).toBe('');
  });

  it('maps a plain-text access rejection separately from auth failure', async () => {
    upstreamStatus = 403;
    upstreamHeaders = { 'content-type': 'text/plain' };
    const response = await fetch(gatewayUrl('/api/config'));
    expect(response.status).toBe(502);
    expect(await response.json()).toMatchObject({ code: 'NODE_ACCESS_DENIED' });
  });

  it('rejects paths outside the api namespace', async () => {
    const response = await fetch(gatewayUrl('/index.html'));
    expect(response.status).toBe(502);
    expect(await response.json()).toMatchObject({ code: 'NODE_BAD_RESPONSE' });
    expect(recorded).toHaveLength(0);
  });

  it('ignores the host of an absolute-form request target', async () => {
    const status = await absoluteRequest(`http://127.0.0.1:${evilPort}/api/workspace?a=1`);

    expect(status).toBe(200);
    expect(evilHits).toBe(0);
    expect(recorded).toHaveLength(1);
    expect(recorded[0].url).toBe('/api/workspace?a=1');
    expect(recorded[0].headers['x-pmux-token']).toBe('remote-secret');
  });

  it('closes the client response when the upstream stream breaks', async () => {
    const response = await fetch(gatewayUrl('/api/abort'));
    await expect(response.text()).rejects.toThrow();
  });

  it('projects config even with trailing or duplicate slashes and rejects local-only paths', async () => {
    upstreamBody = {
      appTheme: 'dark',
      codexEnvironment: { ANTHROPIC_AUTH_TOKEN: 'remote-secret' },
    };
    const trailing = await fetch(gatewayUrl('/api/config/'));
    expect(trailing.status).toBe(200);
    expect(await trailing.json()).toEqual({ appTheme: 'dark', remote: true });
    expect(recorded[0].url).toBe('/api/config');

    const localBypass = await fetch(gatewayUrl('/api//codex/launch-args'));
    expect(localBypass.status).toBe(502);
    expect((await localBypass.json()).code).toBe('NODE_BAD_RESPONSE');
    expect(recorded).toHaveLength(1);
  });

  it('drops connection-named hop-by-hop headers on upstream responses', async () => {
    upstreamHeaders = { connection: 'keep-alive, X-Upstream-Internal', 'x-upstream-internal': 'leak' };
    const response = await fetch(gatewayUrl('/api/workspace'));
    expect(response.status).toBe(200);
    expect(response.headers.get('x-upstream-internal')).toBeNull();
  });

  it('streams large non-auth 403 responses without truncating them', async () => {
    upstreamStatus = 403;
    const largePayload = { error: 'path-denied', detail: 'x'.repeat(80 * 1024) };
    upstreamBody = largePayload;
    const response = await fetch(gatewayUrl('/api/timeline/entries'));
    expect(response.status).toBe(403);
    expect(await response.json()).toEqual(largePayload);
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
