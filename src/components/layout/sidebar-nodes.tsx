import { useMemo, useState } from 'react';
import { useTranslations } from 'next-intl';
import { ChevronRight, Folder, Monitor, Server } from 'lucide-react';
import { cn } from '@/lib/utils';
import { reportRemoteNodeError, selectRemoteNode, useNodesOverview } from '@/hooks/use-remote-nodes';
import { useActiveNodeIdStable } from '@/hooks/use-remote-node-context';
import type { INodeSummary } from '@/lib/remote-node-protocol';

const countLabel = (summary: INodeSummary): string => {
  const { busy, waiting } = summary.counts;
  if (busy === 0 && waiting === 0) return '';
  return `${busy}/${busy + waiting}`;
};

interface ISidebarNodesProps {
  mobile?: boolean;
  onNavigate?: () => void;
}

const SidebarNodes = ({ mobile = false, onNavigate }: ISidebarNodesProps) => {
  const t = useTranslations('remoteNodes');
  const { data: overview } = useNodesOverview();
  const activeNodeId = useActiveNodeIdStable();
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [switching, setSwitching] = useState(false);

  const entries = useMemo(() => {
    const local = overview?.local;
    if (!local) return [];
    const remote = Array.isArray(overview.nodes) ? overview.nodes : [];
    return [
      { key: 'local', nodeId: null, summary: local },
      ...remote.map((summary) => ({ key: summary.id ?? '', nodeId: summary.id, summary })),
    ];
  }, [overview]);

  if (entries.length <= 1) return null;

  const handleSelect = async (nodeId: string | null, workspaceId?: string) => {
    if (switching) return;
    setSwitching(true);
    try {
      onNavigate?.();
      await selectRemoteNode(nodeId, workspaceId ? { workspaceId } : undefined);
    } catch (error) {
      reportRemoteNodeError(error);
    } finally {
      setSwitching(false);
    }
  };

  return (
    <div className={cn('shrink-0 px-2 pb-1', mobile && 'px-3')}>
      <div className={cn('flex items-center gap-1 px-1 pb-1 text-[10px] font-medium uppercase tracking-wide text-muted-foreground/70', mobile && 'min-h-6 text-xs')}>
        <span>{t('nodesTitle')}</span>
      </div>
      <ul className={cn('space-y-0.5 overflow-y-auto', mobile ? 'max-h-40' : 'max-h-48')}>
        {entries.map(({ key, nodeId, summary }) => {
          const isActive = nodeId === activeNodeId;
          const isExpanded = expandedId === key;
          const offline = summary.online === false;
          const incompatible = summary.error?.code === 'NODE_INCOMPATIBLE';
          return (
            <li key={key}>
              <div
                className={cn(
                  'flex items-center gap-1.5 rounded px-1.5 py-1 text-xs',
                  mobile && 'min-h-11 text-sm',
                  isActive ? 'bg-sidebar-accent text-foreground' : 'text-muted-foreground hover:bg-sidebar-accent/60',
                )}
              >
                {nodeId === null ? (
                  <Monitor className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                ) : (
                  <Server className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                )}
                <span
                  className={cn(
                    'h-1.5 w-1.5 shrink-0 rounded-full',
                    offline ? 'bg-ui-red' : summary.online ? 'bg-ui-green' : 'bg-muted-foreground/40',
                  )}
                  aria-hidden="true"
                />
                <button
                  type="button"
                  disabled={switching || incompatible}
                  title={incompatible ? t('errors.incompatible') : offline ? t('nodeOffline') : undefined}
                  className="min-w-0 flex-1 truncate text-left disabled:cursor-not-allowed disabled:opacity-50"
                  onClick={() => handleSelect(nodeId)}
                  aria-current={isActive ? 'true' : undefined}
                >
                  {nodeId === null ? t('localNode') : summary.name}
                </button>
                {offline ? (
                  <span className="shrink-0 text-[10px] text-ui-red">
                    {incompatible ? summary.error?.code : t('nodeOffline')}
                  </span>
                ) : (
                  <span className="shrink-0 text-[10px] tabular-nums text-muted-foreground/70">
                    {countLabel(summary)}
                  </span>
                )}
                {!isActive && summary.workspaces.length > 0 && (
                  <button
                    type="button"
                    className="shrink-0 rounded p-0.5 text-muted-foreground/70 hover:text-foreground"
                    onClick={() => setExpandedId(isExpanded ? null : key)}
                    aria-label={t('toggleWorkspaces', { name: nodeId === null ? t('localNode') : summary.name })}
                    aria-expanded={isExpanded}
                  >
                    <ChevronRight className={cn('h-3.5 w-3.5 transition-transform', isExpanded && 'rotate-90')} />
                  </button>
                )}
              </div>
              {isExpanded && !isActive && (
                <ul className="mt-0.5 space-y-0.5 pl-5">
                  {summary.workspaces.map((workspace) => (
                    <li key={workspace.id}>
                      <button
                        type="button"
                        disabled={switching || incompatible}
                        className={cn(
                          'flex w-full items-center gap-1.5 rounded px-1.5 py-1 text-left text-[11px] text-muted-foreground hover:bg-sidebar-accent/60 hover:text-foreground disabled:opacity-50',
                          mobile && 'min-h-11 text-sm',
                        )}
                        onClick={() => handleSelect(nodeId, workspace.id)}
                      >
                        <Folder className="h-3 w-3 shrink-0" aria-hidden="true" />
                        <span className="truncate">{workspace.name}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
};

export default SidebarNodes;
