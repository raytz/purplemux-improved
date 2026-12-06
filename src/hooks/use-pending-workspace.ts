import { useEffect } from 'react';
import useWorkspaceStore from '@/hooks/use-workspace-store';
import { useSelectWorkspace } from '@/hooks/use-sidebar-actions';
import { takePendingWorkspace } from '@/hooks/use-remote-nodes';

export const usePendingWorkspace = () => {
  const selectWorkspace = useSelectWorkspace();

  useEffect(() => {
    const pending = takePendingWorkspace();
    if (!pending) return;
    const { workspaces } = useWorkspaceStore.getState();
    if (!workspaces.some((workspace) => workspace.id === pending)) return;
    selectWorkspace(pending);
  }, [selectWorkspace]);
};
