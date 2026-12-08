import { create } from 'zustand';
import type { IRemoteNodePublic } from '@/lib/remote-node-protocol';

interface IRemoteNodeState {
  /** True once the active-node query has resolved at least once. */
  loaded: boolean;
  activeNodeId: string | null;
  activeNode: IRemoteNodePublic | null;
  setActiveNode: (nodeId: string | null, node: IRemoteNodePublic | null) => void;
}

const useRemoteNodeStore = create<IRemoteNodeState>((set) => ({
  loaded: false,
  activeNodeId: null,
  activeNode: null,
  setActiveNode: (activeNodeId, activeNode) => set({ loaded: true, activeNodeId, activeNode }),
}));

export const useActiveRemoteNode = () => useRemoteNodeStore((s) => s.activeNode);

export const useIsRemoteMode = () => useRemoteNodeStore((s) => s.activeNodeId !== null);

export default useRemoteNodeStore;
