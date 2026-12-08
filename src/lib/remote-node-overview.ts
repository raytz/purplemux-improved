import os from 'os';
import pkg from '../../package.json';
import { getStatusManager } from '@/lib/status-manager';
import { getWorkspaces } from '@/lib/workspace-store';
import { fetchPeerOverview } from '@/lib/remote-node-client';
import { listRemoteNodes } from '@/lib/remote-nodes';
import {
  NODE_API_VERSION,
  nodeError,
  type INodeSummary,
  type INodesOverview,
  type IRemoteNode,
} from '@/lib/remote-node-protocol';

// At or above the browser's 5s poll interval so consecutive polls are served
// from cache, including the failure entries that keep offline nodes from
// timing out every poll (spec §6).
const OVERVIEW_CACHE_MS = 6000;

const g = globalThis as unknown as {
  __ptRemoteOverviewCache?: Map<string, { at: number; summary: INodeSummary }>;
  __ptRemoteOverviewInflight?: Map<string, Promise<INodeSummary>>;
};

const cache = (): Map<string, { at: number; summary: INodeSummary }> => {
  if (!g.__ptRemoteOverviewCache) g.__ptRemoteOverviewCache = new Map();
  return g.__ptRemoteOverviewCache;
};

const inflight = (): Map<string, Promise<INodeSummary>> => {
  if (!g.__ptRemoteOverviewInflight) g.__ptRemoteOverviewInflight = new Map();
  return g.__ptRemoteOverviewInflight;
};

export const invalidateRemoteNodeOverview = (nodeId?: string): void => {
  if (nodeId) {
    cache().delete(nodeId);
    inflight().delete(nodeId);
    return;
  }
  cache().clear();
  inflight().clear();
};

export const getLocalNodeSummary = async (): Promise<INodeSummary> => {
  const { workspaces, groups } = await getWorkspaces();
  const tabs = getStatusManager().getAllForClient();
  let busy = 0;
  let waiting = 0;
  for (const entry of Object.values(tabs)) {
    if (entry.cliState === 'busy') busy += 1;
    else if (entry.cliState === 'needs-input' || entry.cliState === 'ready-for-review') waiting += 1;
  }

  return {
    id: null,
    name: 'Local',
    hostname: os.hostname(),
    online: true,
    version: pkg.version,
    apiVersion: NODE_API_VERSION,
    workspaces: workspaces.map((workspace) => ({
      id: workspace.id,
      name: workspace.name,
      groupId: workspace.groupId ?? null,
    })),
    groups: (groups ?? []).map((group) => ({ id: group.id, name: group.name })),
    counts: { busy, waiting },
  };
};

export const getRemoteNodeSummary = async (node: IRemoteNode): Promise<INodeSummary> => {
  const cached = cache().get(node.id);
  if (cached && Date.now() - cached.at < OVERVIEW_CACHE_MS) return cached.summary;

  const pending = inflight();
  const running = pending.get(node.id);
  if (running) return running;

  const entry: { promise?: Promise<INodeSummary> } = {};
  const promise = (async (): Promise<INodeSummary> => {
    try {
      const summary = await fetchPeerOverview(node);
      if (pending.get(node.id) === entry.promise) cache().set(node.id, { at: Date.now(), summary });
      return summary;
    } catch (error) {
      const code = error instanceof Error && 'code' in error && typeof error.code === 'string'
        ? error.code
        : 'NODE_UNREACHABLE';
      const normalized = nodeError(
        code === 'NODE_TIMEOUT' || code === 'NODE_AUTH_FAILED' || code === 'NODE_ACCESS_DENIED'
          || code === 'NODE_INCOMPATIBLE' || code === 'NODE_BAD_RESPONSE'
          ? code
          : 'NODE_UNREACHABLE',
        error instanceof Error ? error.message : 'Remote node is unreachable',
      );
      const summary: INodeSummary = {
        id: node.id,
        name: node.name,
        online: false,
        workspaces: [],
        groups: [],
        counts: { busy: 0, waiting: 0 },
        error: normalized,
      };
      if (pending.get(node.id) === entry.promise) cache().set(node.id, { at: Date.now(), summary });
      return summary;
    } finally {
      if (pending.get(node.id) === entry.promise) pending.delete(node.id);
    }
  })();
  entry.promise = promise;
  pending.set(node.id, promise);
  return promise;
};

export const getNodesOverview = async (): Promise<INodesOverview> => {
  const nodes = await listRemoteNodes();
  const [local, summaries] = await Promise.all([
    getLocalNodeSummary(),
    Promise.all(nodes.map(getRemoteNodeSummary)),
  ]);
  return { local, nodes: summaries };
};
