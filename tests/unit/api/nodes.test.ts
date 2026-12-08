import { createServer, type Server } from 'node:http';
import type { NextApiRequest, NextApiResponse } from 'next';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  listRemoteNodes: vi.fn(),
  getRemoteNodesSnapshot: vi.fn(),
  createRemoteNode: vi.fn(),
  updateRemoteNode: vi.fn(),
  deleteRemoteNode: vi.fn(),
  getRemoteNode: vi.fn(),
  fetchPeerInfo: vi.fn(),
  setNodeCookie: vi.fn(),
  invalidateRemoteNodeOverview: vi.fn(),
}));

vi.mock('@/lib/remote-nodes', async () => {
  const actual = await vi.importActual<typeof import('@/lib/remote-nodes')>('@/lib/remote-nodes');
  return {
    ...actual,
    listRemoteNodes: mocks.listRemoteNodes,
    getRemoteNodesSnapshot: mocks.getRemoteNodesSnapshot,
    createRemoteNode: mocks.createRemoteNode,
    updateRemoteNode: mocks.updateRemoteNode,
    deleteRemoteNode: mocks.deleteRemoteNode,
    getRemoteNode: mocks.getRemoteNode,
  };
});

vi.mock('@/lib/remote-node-client', () => ({
  fetchPeerInfo: mocks.fetchPeerInfo,
  RemoteNodeClientError: class RemoteNodeClientError extends Error {
    readonly code: string;
    constructor(error: { code: string; message: string }) {
      super(error.message);
      this.code = error.code;
    }
    toError() { return { code: this.code, message: this.message }; }
  },
}));

vi.mock('@/lib/remote-node-cookie', async () => {
  const actual = await vi.importActual<typeof import('@/lib/remote-node-cookie')>('@/lib/remote-node-cookie');
  return { ...actual, setNodeCookie: mocks.setNodeCookie };
});

vi.mock('@/lib/remote-node-overview', () => ({
  invalidateRemoteNodeOverview: mocks.invalidateRemoteNodeOverview,
}));

vi.mock('@/lib/auth', () => ({ isSecureRequest: () => false }));

import { RemoteNodeStorageError } from '@/lib/remote-nodes';

import { RemoteNodeClientError } from '@/lib/remote-node-client';
import listHandler from '@/pages/api/nodes/index';
import nodeHandler from '@/pages/api/nodes/[nodeId]';
import selectHandler from '@/pages/api/nodes/select';

let server: Server;
let origin: string;

const storedNode = {
  id: 'node_abcdefgh1234',
  name: 'Home',
  baseUrl: 'http://10.0.0.2:8022',
  token: 'super-secret',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};

beforeAll(async () => {
  server = createServer((incoming, outgoing) => {
    const parsed = new URL(incoming.url!, 'http://localhost');
    const segments = parsed.pathname.split('/').filter(Boolean);
    const query: Record<string, string> = Object.fromEntries(parsed.searchParams);
    if (segments[0] === 'api' && segments[1] === 'nodes' && segments[2]) query.nodeId = segments[2];

    const chunks: Buffer[] = [];
    incoming.on('data', (chunk) => chunks.push(chunk as Buffer));
    incoming.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf-8');
      let body: unknown;
      try {
        body = raw ? JSON.parse(raw) : undefined;
      } catch {
        body = undefined;
      }
      const req = Object.assign(incoming, { query, cookies: {}, body }) as unknown as NextApiRequest;
      const res = outgoing as NextApiResponse;
      res.status = (code) => { res.statusCode = code; return res; };
      res.json = (data) => { res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(data)); return res; };
      const handler = parsed.pathname === '/api/nodes'
        ? listHandler
        : parsed.pathname === '/api/nodes/select'
          ? selectHandler
          : nodeHandler;
      void handler(req, res);
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  origin = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
});

beforeEach(() => {
  vi.clearAllMocks();
  mocks.listRemoteNodes.mockResolvedValue([storedNode]);
  mocks.getRemoteNodesSnapshot.mockResolvedValue({ nodes: [storedNode], readable: true });
  mocks.getRemoteNode.mockResolvedValue(storedNode);
  mocks.createRemoteNode.mockResolvedValue(storedNode);
  mocks.updateRemoteNode.mockResolvedValue(storedNode);
  mocks.deleteRemoteNode.mockResolvedValue(true);
  mocks.fetchPeerInfo.mockResolvedValue({ app: 'purplemux', version: '0.5.19', apiVersion: 1, hostname: 'b' });
});

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

describe('node api', () => {
  it('lists nodes without exposing the token', async () => {
    const response = await fetch(`${origin}/api/nodes`);
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.nodes).toHaveLength(1);
    expect(body.nodes[0].hasToken).toBe(true);
    expect(body.nodes[0].token).toBeUndefined();
    expect(JSON.stringify(body)).not.toContain('super-secret');
    expect(response.headers.get('cache-control')).toBe('no-store');
  });

  it('rejects an unknown method', async () => {
    const response = await fetch(`${origin}/api/nodes`, { method: 'DELETE' });
    expect(response.status).toBe(405);
  });

  it('creates a node', async () => {
    const response = await fetch(`${origin}/api/nodes`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Home', baseUrl: 'http://10.0.0.2:8022', token: 'tok' }),
    });
    const body = await response.json();

    expect(response.status).toBe(201);
    expect(body.node.id).toBe(storedNode.id);
    expect(body.node.token).toBeUndefined();
    expect(mocks.createRemoteNode).toHaveBeenCalledWith({
      name: 'Home',
      baseUrl: 'http://10.0.0.2:8022',
      token: 'tok',
    });
  });

  it('returns 404 for an unknown node id', async () => {
    const response = await fetch(`${origin}/api/nodes/node_missing`);
    const body = await response.json();

    expect(response.status).toBe(404);
    expect(body.code).toBe('NODE_NOT_FOUND');
  });

  it('deletes a node', async () => {
    const response = await fetch(`${origin}/api/nodes/node_abcdefgh1234`, { method: 'DELETE' });
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ ok: true, wasActive: false });
    expect(mocks.deleteRemoteNode).toHaveBeenCalledWith('node_abcdefgh1234');
  });

  it('selects a node after confirming the peer protocol', async () => {
    const response = await fetch(`${origin}/api/nodes/select`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ nodeId: storedNode.id }),
    });

    expect(response.status).toBe(200);
    expect(mocks.fetchPeerInfo).toHaveBeenCalledTimes(1);
    expect(mocks.setNodeCookie).toHaveBeenCalledWith(expect.anything(), storedNode.id, false);
  });

  it('blocks switching to an incompatible peer', async () => {
    mocks.fetchPeerInfo.mockRejectedValue(
      new RemoteNodeClientError({ code: 'NODE_INCOMPATIBLE', message: 'unsupported' }),
    );

    const response = await fetch(`${origin}/api/nodes/select`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ nodeId: storedNode.id }),
    });

    expect(response.status).toBe(502);
    expect((await response.json()).code).toBe('NODE_INCOMPATIBLE');
    expect(mocks.setNodeCookie).not.toHaveBeenCalled();
  });

  it('allows selecting an unreachable node to show its offline page', async () => {
    mocks.fetchPeerInfo.mockRejectedValue(
      new RemoteNodeClientError({ code: 'NODE_UNREACHABLE', message: 'down' }),
    );

    const response = await fetch(`${origin}/api/nodes/select`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ nodeId: storedNode.id }),
    });

    expect(response.status).toBe(200);
    expect(mocks.setNodeCookie).toHaveBeenCalledWith(expect.anything(), storedNode.id, false);
  });

  it('clears the selection without querying a peer', async () => {
    const response = await fetch(`${origin}/api/nodes/select`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ nodeId: null }),
    });

    expect(response.status).toBe(200);
    expect(mocks.fetchPeerInfo).not.toHaveBeenCalled();
    expect(mocks.setNodeCookie).toHaveBeenCalledWith(expect.anything(), null, false);
  });

  it('returns 503 when the node registry is unreadable on writes and invalidates overview on mutations', async () => {
    mocks.createRemoteNode.mockRejectedValueOnce(new RemoteNodeStorageError('unreadable'));
    const createRes = await fetch(`${origin}/api/nodes`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Home', baseUrl: 'http://10.0.0.2:8022', token: 'tok' }),
    });
    expect(createRes.status).toBe(503);

    mocks.deleteRemoteNode.mockRejectedValueOnce(new RemoteNodeStorageError('unreadable'));
    const deleteRes = await fetch(`${origin}/api/nodes/node_abcdefgh1234`, { method: 'DELETE' });
    expect(deleteRes.status).toBe(503);

    const patchRes = await fetch(`${origin}/api/nodes/node_abcdefgh1234`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Renamed' }),
    });
    expect(patchRes.status).toBe(200);
    expect(mocks.invalidateRemoteNodeOverview).toHaveBeenCalledWith('node_abcdefgh1234');
  });
});
