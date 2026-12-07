import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/logger', () => ({
  createLogger: () => ({ warn: vi.fn(), info: vi.fn(), debug: vi.fn(), error: vi.fn() }),
}));

import {
  fetchPeerInfo,
  fetchPeerOverview,
  RemoteNodeClientError,
  testRemoteNode,
} from '@/lib/remote-node-client';
import type { IRemoteNode } from '@/lib/remote-node-protocol';

const node: IRemoteNode = {
  id: 'node_abcdefgh1234',
  name: 'Home',
  baseUrl: 'http://10.0.0.2:8022',
  token: 'secret-token',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};

const jsonResponse = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('remote node client', () => {
  it('sends the node token and never the browser cookie', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      jsonResponse(200, { app: 'purplemux', version: '1.0.0', apiVersion: 1, hostname: 'home' }),
    );
    vi.stubGlobal('fetch', fetchMock);

    const info = await fetchPeerInfo(node);

    expect(info).toEqual({ app: 'purplemux', version: '1.0.0', apiVersion: 1, hostname: 'home' });
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('http://10.0.0.2:8022/api/nodes/peer-info');
    expect(init.headers['x-pmux-token']).toBe('secret-token');
    expect(init.headers.cookie).toBeUndefined();
    expect(init.redirect).toBe('manual');
  });

  it('maps rejected tokens to an auth failure', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse(401, { error: 'Unauthorized' })));
    await expect(fetchPeerInfo(node)).rejects.toMatchObject({ code: 'NODE_AUTH_FAILED' });
  });

  it('maps redirects and server errors to a bad response', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(null, { status: 302 })));
    await expect(fetchPeerInfo(node)).rejects.toMatchObject({ code: 'NODE_BAD_RESPONSE' });

    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse(500, {})));
    await expect(fetchPeerInfo(node)).rejects.toMatchObject({ code: 'NODE_BAD_RESPONSE' });
  });

  it('treats a missing peer endpoint as an incompatible node', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse(404, {})));
    await expect(fetchPeerInfo(node)).rejects.toMatchObject({ code: 'NODE_INCOMPATIBLE' });
  });

  it('keeps the configured node name in the remote overview', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse(200, {
      id: null,
      name: 'Local',
      workspaces: [{ id: 'ws_remote', name: 'Remote', groupId: null }],
      groups: [],
      counts: { busy: 0, waiting: 0 },
    })));

    const summary = await fetchPeerOverview(node);

    expect(summary.name).toBe('Home');
  });

  it('maps transport failures to an unreachable node', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('ECONNREFUSED')));
    await expect(fetchPeerInfo(node)).rejects.toMatchObject({ code: 'NODE_UNREACHABLE' });
  });

  it('maps aborts to a timeout', async () => {
    const abortError = new Error('The operation was aborted');
    abortError.name = 'AbortError';
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(abortError));
    await expect(fetchPeerInfo(node)).rejects.toMatchObject({ code: 'NODE_TIMEOUT' });
  });

  it('maps source-address rejection separately from token rejection', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('Forbidden', {
      status: 403,
      headers: { 'content-type': 'text/plain' },
    })));
    await expect(fetchPeerInfo(node)).rejects.toMatchObject({ code: 'NODE_ACCESS_DENIED' });
  });

  it('rejects a peer with an incompatible protocol version', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(
      jsonResponse(200, { app: 'purplemux', version: '1.0.0', apiVersion: 99, hostname: 'home' }),
    ));
    await expect(fetchPeerInfo(node)).rejects.toMatchObject({ code: 'NODE_INCOMPATIBLE' });
  });

  it('treats malformed peer info as incompatible', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse(200, { version: '1.0.0' })));
    await expect(fetchPeerInfo(node)).rejects.toMatchObject({ code: 'NODE_INCOMPATIBLE' });
  });

  it('reports a failed connection test without throwing', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse(401, {})));
    const result = await testRemoteNode(node);
    expect(result.ok).toBe(false);
    expect(result.error?.code).toBe('NODE_AUTH_FAILED');
    expect(typeof result.latencyMs).toBe('number');
  });

  it('exposes a serializable error code', async () => {
    const error = new RemoteNodeClientError({ code: 'NODE_TIMEOUT', message: 'timeout' });
    expect(error.toError()).toEqual({ code: 'NODE_TIMEOUT', message: 'timeout' });
  });
});
