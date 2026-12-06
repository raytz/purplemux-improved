import { useMemo, useState } from 'react';
import { useTranslations } from 'next-intl';
import { ChevronRight, Folder, Monitor, Server } from 'lucide-react';
import { cn } from '@/lib/utils';
import { reportRemoteNodeError, selectRemoteNode, useNodesOverview } from '@/hooks/use-remote-nodes';
import useRemoteNodeStore from '@/hooks/use-remote-node-store';
import type { INodeSummary } from '@/lib/remote-node-protocol';

const countLabel = (summary: INodeSummary): string => {
  const { busy, waiting } = summary.counts;
  if (busy === 0 && waiting === 0) return '';
  return `${busy}/${busy + waiting}`;
};

const SidebarNodes = ({ mobile = false }: { mobile?: boolean }) => {
  const t = useTranslations('remoteNodes');
  const { data: overview } = useNodesOverview();
  const activeNodeId = useRemoteNodeStore((s) => s.activeNodeId);
  const [expandedId, setExpandedId] = useState<string | null>(null);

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
    try {
      await selectRemoteNode(nodeId, workspaceId ? { workspaceId } : undefined);
    } catch (error) {
      reportRemoteNodeError(error);
    }
  };

  return (
    <div className={cn('shrink-0 px-2 pb-1', mobile && 'px-3')}>
      <div className={cn('flex items-center gap-1 px-1 pb-1 text-[10px] font-medium uppercase tracking-wide text-muted-foreground/70', mobile && 'min-h-6 text-xs')}>
        <span>{t('nodesTitle')}</span>
      </div>
      <ul className="space-y-0.5">
        {entries.map(({ key, nodeId, summary }) => {
          const isActive = nodeId === activeNodeId;
          const isExpanded = expandedId === key;
          const offline = summary.online === false;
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
                  className="min-w-0 flex-1 truncate text-left"
                  onClick={() => handleSelect(nodeId)}
                  aria-current={isActive ? 'true' : undefined}
                >
                  {nodeId === null ? t('localNode') : summary.name}
                </button>
                <span className="shrink-0 text-[10px] tabular-nums text-muted-foreground/70">
                  {countLabel(summary)}
                </span>
                {summary.workspaces.length > 0 && (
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
                  {summary.workspaces.length === 0 && (
                    <li className="px-1.5 py-0.5 text-[11px] text-muted-foreground/60">
                      {offline ? t('nodeOffline') : t('noWorkspaces')}
                    </li>
                  )}
                  {summary.workspaces.map((workspace) => (
                    <li key={workspace.id}>
                    <button
                      type="button"
                      className={cn(
                        'flex w-full items-center gap-1.5 rounded px-1.5 py-1 text-left text-[11px] text-muted-foreground hover:bg-sidebar-accent/60 hover:text-foreground',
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
