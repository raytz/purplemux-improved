import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { Monitor, Server } from 'lucide-react';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { reportRemoteNodeError, selectRemoteNode, useNodesOverview } from '@/hooks/use-remote-nodes';
import { useActiveRemoteNode } from '@/hooks/use-remote-node-store';
import { useActiveNodeIdStable } from '@/hooks/use-remote-node-context';

interface IRemoteNodeBadgeProps {
  showBackButton?: boolean;
}

const RemoteNodeBadge = ({ showBackButton = false }: IRemoteNodeBadgeProps) => {
  const t = useTranslations('remoteNodes');
  const activeNodeId = useActiveNodeIdStable();
  const activeNode = useActiveRemoteNode();
  const { data: overview } = useNodesOverview();
  const [switching, setSwitching] = useState(false);

  if (!activeNodeId) return null;

  const activeSummary = overview?.nodes.find((summary) => summary.id === activeNodeId);
  const displayName = activeNode?.name ?? activeSummary?.name;
  if (!displayName) return null;

  const handleSelect = async (nodeId: string | null) => {
    if (switching) return;
    setSwitching(true);
    try {
      await selectRemoteNode(nodeId);
    } catch (error) {
      reportRemoteNodeError(error);
    } finally {
      setSwitching(false);
    }
  };

  const offline = activeSummary?.online === false;

  return (
    <div className="flex shrink-0 items-center gap-1">
      <Popover>
        <PopoverTrigger
          render={
            <button
              type="button"
              className={cn(
                'flex h-7 max-w-[180px] items-center gap-1.5 rounded px-2 text-xs hover:bg-accent',
                offline ? 'text-ui-red' : 'text-muted-foreground',
              )}
              aria-label={t('currentNode')}
            >
              <Server className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span className="truncate">{displayName}</span>
              {offline && <span className="shrink-0 text-[10px] font-medium">({t('nodeOffline')})</span>}
            </button>
          }
        />
        <PopoverContent align="start" className="w-64">
          <p className="px-1 text-xs font-medium text-muted-foreground">{t('nodesTitle')}</p>
          <div className="flex flex-col">
            <button
              type="button"
              disabled={switching}
              className="flex items-center gap-2 rounded px-1.5 py-1.5 text-left text-xs hover:bg-accent disabled:opacity-50"
              onClick={() => handleSelect(null)}
            >
              <Monitor className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span className="flex-1 truncate">{t('localNode')}</span>
            </button>
            {(overview?.nodes ?? []).map((summary) => {
              const incompatible = summary.error?.code === 'NODE_INCOMPATIBLE';
              return (
                <button
                  key={summary.id ?? summary.name}
                  type="button"
                  disabled={switching || incompatible}
                  className={cn(
                    'flex items-center gap-2 rounded px-1.5 py-1.5 text-left text-xs hover:bg-accent disabled:cursor-not-allowed disabled:opacity-50',
                    summary.id === activeNodeId && 'bg-accent',
                  )}
                  onClick={() => handleSelect(summary.id)}
                >
                  <Server className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span
                    className={cn(
                      'h-1.5 w-1.5 shrink-0 rounded-full',
                      summary.online ? 'bg-ui-green' : 'bg-ui-red',
                    )}
                    aria-hidden="true"
                  />
                  <span className="flex-1 truncate">{summary.name}</span>
                  {summary.online === false && (
                    <span className="shrink-0 text-[10px] text-ui-red">
                      {incompatible ? t('errors.incompatible') : t('nodeOffline')}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
          <Button variant="outline" size="sm" className="w-full" disabled={switching} onClick={() => handleSelect(null)}>
            {t('backToLocal')}
          </Button>
        </PopoverContent>
      </Popover>
      {showBackButton && (
        <Button
          variant="ghost"
          size="sm"
          className="h-7 px-2 text-xs text-muted-foreground hover:text-foreground"
          disabled={switching}
          onClick={() => handleSelect(null)}
        >
          {t('backToLocal')}
        </Button>
      )}
    </div>
  );
};

export default RemoteNodeBadge;
