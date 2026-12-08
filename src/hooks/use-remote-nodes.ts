import { useEffect } from 'react';
import useSWR from 'swr';
import { toast } from 'sonner';
import type { INodesOverview, IRemoteNodePublic } from '@/lib/remote-node-protocol';
import useRemoteNodeStore from '@/hooks/use-remote-node-store';

const NODE_CHANNEL = 'pmux-node-channel';
const PENDING_WORKSPACE_KEY = 'pmux:pending-workspace';
const DELETED_ACTIVE_NODE_KEY = 'pmux:deleted-active-node';

const fetcher = async (url: string) => {
  const response = await fetch(url, { headers: { accept: 'application/json' }, cache: 'no-store' });
  if (!response.ok) throw new Error(`Request failed with status ${response.status}`);
  return response.json();
};

export interface IActiveNodeResponse {
  nodeId: string | null;
  node: IRemoteNodePublic | null;
}

const OVERVIEW_VISIBLE_INTERVAL_MS = 5000;
const OVERVIEW_HIDDEN_INTERVAL_MS = 15000;

export const useNodesOverview = () =>
  useSWR<INodesOverview>('/api/nodes/overview', fetcher, {
    refreshInterval: () => (typeof document !== 'undefined' && document.visibilityState === 'hidden'
      ? OVERVIEW_HIDDEN_INTERVAL_MS
      : OVERVIEW_VISIBLE_INTERVAL_MS),
    refreshWhenHidden: true,
    revalidateOnFocus: true,
    dedupingInterval: 5000,
    shouldRetryOnError: false,
  });

export const useActiveNodeQuery = () =>
  useSWR<IActiveNodeResponse>('/api/nodes/active', fetcher, {
    refreshInterval: 30000,
    revalidateOnFocus: true,
    dedupingInterval: 5000,
    shouldRetryOnError: false,
  });

export const setPendingWorkspace = (workspaceId: string) => {
  try {
    sessionStorage.setItem(PENDING_WORKSPACE_KEY, workspaceId);
  } catch {
    // storage unavailable; the workspace simply is not preselected
  }
};

export const takePendingWorkspace = (): string | null => {
  try {
    const value = sessionStorage.getItem(PENDING_WORKSPACE_KEY);
    sessionStorage.removeItem(PENDING_WORKSPACE_KEY);
    return value;
  } catch {
    return null;
  }
};

export const broadcastNodeChange = (nodeId: string | null) => {
  if (typeof BroadcastChannel === 'undefined') return;
  const channel = new BroadcastChannel(NODE_CHANNEL);
  channel.postMessage({ nodeId });
  channel.close();
};

export const markDeletedActiveNode = () => {
  try {
    sessionStorage.setItem(DELETED_ACTIVE_NODE_KEY, '1');
  } catch {
    // storage unavailable; the reload still returns to the local instance
  }
};

export const consumeDeletedActiveNode = (): boolean => {
  try {
    const marked = sessionStorage.getItem(DELETED_ACTIVE_NODE_KEY) !== null;
    sessionStorage.removeItem(DELETED_ACTIVE_NODE_KEY);
    return marked;
  } catch {
    return false;
  }
};

export const selectRemoteNode = async (
  nodeId: string | null,
  options?: { workspaceId?: string },
) => {
  // Before the active-node query answers, the store reports null for every
  // page, so a "back to local" click must not be treated as a no-op.
  const state = useRemoteNodeStore.getState();
  if (!options?.workspaceId && state.loaded && state.activeNodeId === nodeId) return;
  if (options?.workspaceId) setPendingWorkspace(options.workspaceId);

  try {
    const response = await fetch('/api/nodes/select', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ nodeId }),
    });

    if (!response.ok) {
      const body = (await response.json().catch(() => null)) as { error?: string } | null;
      throw new Error(body?.error ?? 'Failed to switch node');
    }

    broadcastNodeChange(nodeId);
    window.location.reload();
  } catch (error) {
    if (options?.workspaceId) takePendingWorkspace();
    throw error;
  }
};

// Broadcasts received while the active-node query is still in flight cannot be
// compared against the store (it still reports null); defer the decision until
// the query resolves, otherwise a tab loading node B would swallow a "back to
// local" broadcast and keep rendering — and writing to — node B's data.
let pendingBroadcastNodeId: string | null | undefined;

export const useRemoteNodeSync = () => {
  const setActiveNode = useRemoteNodeStore((s) => s.setActiveNode);
  const { data } = useActiveNodeQuery();

  useEffect(() => {
    if (!data) return;
    setActiveNode(data.nodeId, data.node);
    if (pendingBroadcastNodeId !== undefined) {
      const deferred = pendingBroadcastNodeId;
      pendingBroadcastNodeId = undefined;
      if (deferred !== data.nodeId) window.location.reload();
    }
  }, [data, setActiveNode]);

  useEffect(() => {
    if (typeof BroadcastChannel === 'undefined') return;
    const channel = new BroadcastChannel(NODE_CHANNEL);
    channel.onmessage = (event: MessageEvent<{ nodeId?: string | null }>) => {
      const nextNodeId = event.data?.nodeId ?? null;
      if (!useRemoteNodeStore.getState().loaded) {
        pendingBroadcastNodeId = nextNodeId;
        return;
      }
      if (nextNodeId === useRemoteNodeStore.getState().activeNodeId) return;
      window.location.reload();
    };
    return () => channel.close();
  }, []);
};

export const reportRemoteNodeError = (error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  toast.error(message);
};
