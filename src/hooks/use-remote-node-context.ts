import { createContext, useContext } from 'react';
import useRemoteNodeStore, { useIsRemoteMode } from '@/hooks/use-remote-node-store';

/**
 * `undefined` when a page carries no server-side node info (e.g. /login) and
 * consumers must fall back to the live store; `null` is a confirmed local page.
 */
const RemoteNodeSsrContext = createContext<string | null | undefined>(undefined);

export const RemoteNodeSsrProvider = RemoteNodeSsrContext.Provider;

export const useSsrRemoteNodeId = (): string | null | undefined => useContext(RemoteNodeSsrContext);

export const useActiveNodeIdStable = (): string | null => {
  const ssrNodeId = useSsrRemoteNodeId();
  const loaded = useRemoteNodeStore((s) => s.loaded);
  const storeNodeId = useRemoteNodeStore((s) => s.activeNodeId);
  if (loaded || ssrNodeId === undefined) return storeNodeId;
  return ssrNodeId;
};

/**
 * Remote detection that is stable on the first paint: the SSR prop decides
 * until the active-node query has answered, then the live store takes over.
 * Hiding local-only UI on the store alone flashes it during the hydration
 * window of a remote page.
 */
export const useIsRemoteModeStable = (): boolean => {
  const ssrNodeId = useSsrRemoteNodeId();
  const loaded = useRemoteNodeStore((s) => s.loaded);
  const storeIsRemote = useIsRemoteMode();
  if (loaded || ssrNodeId === undefined) return storeIsRemote;
  return ssrNodeId !== null;
};
