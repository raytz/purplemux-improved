import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  getWorkspaces: vi.fn(),
  getStatusManager: vi.fn(),
  listRemoteNodes: vi.fn(),
  fetchPeerOverview: vi.fn(),
}));

vi.mock('@/lib/workspace-store', () => ({ getWorkspaces: mocks.getWorkspaces }));
vi.mock('@/lib/status-manager', () => ({ getStatusManager: mocks.getStatusManager }));
vi.mock('@/lib/remote-nodes', () => ({ listRemoteNodes: mocks.listRemoteNodes }));
vi.mock('@/lib/remote-node-client', () => ({ fetchPeerOverview: mocks.fetchPeerOverview }));

import { getNodesOverview, getRemoteNodeSummary, invalidateRemoteNodeOverview } from '@/lib/remote-node-overview';
import type { IRemoteNode } from '@/lib/remote-node-protocol';

const node = (id: string): IRemoteNode => ({
  id,
  name: id,
  baseUrl: 'http://10.0.0.2:8022',
  token: 'tok',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
});

beforeEach(() => {
  vi.resetAllMocks();
  const state = globalThis as unknown as Record<string, unknown>;
  delete state.__ptRemoteOverviewCache;
  delete state.__ptRemoteOverviewInflight;

  mocks.getWorkspaces.mockResolvedValue({
    workspaces: [{ id: 'ws_local', name: 'Local ws', groupId: null }],
    groups: [{ id: 'g1', name: 'Group' }],
    activeWorkspaceId: 'ws_local',
    sidebarCollapsed: false,
    sidebarWidth: 220,
  });
  mocks.getStatusManager.mockReturnValue({
    getAllForClient: () => ({
      tab1: { cliState: 'busy' },
      tab2: { cliState: 'needs-input' },
      tab3: { cliState: 'idle' },
    }),
  });
  mocks.listRemoteNodes.mockResolvedValue([]);
});

describe('node overview aggregation', () => {
  it('summarizes the local instance', async () => {
    const overview = await getNodesOverview();
    expect(overview.local.id).toBeNull();
    expect(overview.local.workspaces).toHaveLength(1);
    expect(overview.local.counts).toEqual({ busy: 1, waiting: 1 });
    expect(overview.nodes).toEqual([]);
  });

  it('aggregates remote nodes and keeps a failure local to that node', async () => {
    mocks.listRemoteNodes.mockResolvedValue([node('node_online0001'), node('node_offline001')]);
    mocks.fetchPeerOverview.mockImplementation(async (target: IRemoteNode) => {
      if (target.id === 'node_offline001') {
        const error = new Error('unreachable');
        (error as Error & { code?: string }).code = 'NODE_UNREACHABLE';
        throw error;
      }
      return {
        id: target.id,
        name: 'Home',
        online: true,
        workspaces: [{ id: 'ws_remote', name: 'Remote ws', groupId: null }],
        groups: [],
        counts: { busy: 2, waiting: 0 },
      };
    });

    const overview = await getNodesOverview();

    expect(overview.nodes).toHaveLength(2);
    const online = overview.nodes.find((summary) => summary.id === 'node_online0001');
    const offline = overview.nodes.find((summary) => summary.id === 'node_offline001');
    expect(online?.online).toBe(true);
    expect(online?.counts.busy).toBe(2);
    expect(offline?.online).toBe(false);
    expect(offline?.error?.code).toBe('NODE_UNREACHABLE');
    expect(offline?.workspaces).toEqual([]);
  });

  it('caches remote summaries for a short window', async () => {
    mocks.listRemoteNodes.mockResolvedValue([node('node_online0001')]);
    mocks.fetchPeerOverview.mockResolvedValue({
      id: 'node_online0001',
      name: 'Home',
      online: true,
      workspaces: [],
      groups: [],
      counts: { busy: 0, waiting: 0 },
    });

    await getRemoteNodeSummary(node('node_online0001'));
    await getRemoteNodeSummary(node('node_online0001'));

    expect(mocks.fetchPeerOverview).toHaveBeenCalledTimes(1);
  });

  it('caches the offline summary instead of re-querying a dead node on every poll', async () => {
    mocks.listRemoteNodes.mockResolvedValue([node('node_offline001')]);
    mocks.fetchPeerOverview.mockRejectedValue(Object.assign(new Error('unreachable'), { code: 'NODE_UNREACHABLE' }));

    const first = await getRemoteNodeSummary(node('node_offline001'));
    const second = await getRemoteNodeSummary(node('node_offline001'));

    expect(first.online).toBe(false);
    expect(second).toEqual(first);
    expect(mocks.fetchPeerOverview).toHaveBeenCalledTimes(1);
  });

  it('shares one upstream request between concurrent callers of the same node', async () => {
    let resolveFetch: (value: unknown) => void = () => undefined;
    mocks.fetchPeerOverview.mockImplementation(
      () => new Promise((resolve) => { resolveFetch = resolve; }),
    );

    const first = getRemoteNodeSummary(node('node_online0001'));
    const second = getRemoteNodeSummary(node('node_online0001'));
    resolveFetch({ id: 'node_online0001', name: 'Home', online: true, workspaces: [], groups: [], counts: { busy: 0, waiting: 0 } });

    const [summaryA, summaryB] = await Promise.all([first, second]);
    expect(summaryA).toEqual(summaryB);
    expect(mocks.fetchPeerOverview).toHaveBeenCalledTimes(1);
  });

  it('invalidates cached summaries and prevents stale in-flight fetches from repopulating cache', async () => {
    let resolveFirst: (value: unknown) => void = () => undefined;
    mocks.fetchPeerOverview
      .mockImplementationOnce(() => new Promise((resolve) => { resolveFirst = resolve; }))
      .mockResolvedValueOnce({ id: 'node_online0001', name: 'Renamed', online: true, workspaces: [], groups: [], counts: { busy: 1, waiting: 0 } });

    const first = getRemoteNodeSummary(node('node_online0001'));
    invalidateRemoteNodeOverview('node_online0001');
    const second = await getRemoteNodeSummary(node('node_online0001'));
    resolveFirst({ id: 'node_online0001', name: 'Old', online: false, workspaces: [], groups: [], counts: { busy: 0, waiting: 0 } });
    await first;

    expect(second.name).toBe('Renamed');
    expect((await getRemoteNodeSummary(node('node_online0001'))).name).toBe('Renamed');
    expect(mocks.fetchPeerOverview).toHaveBeenCalledTimes(2);
  });
});
