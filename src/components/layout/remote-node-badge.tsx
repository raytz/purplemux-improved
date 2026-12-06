import { useTranslations } from 'next-intl';
import { Monitor, Server } from 'lucide-react';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { reportRemoteNodeError, selectRemoteNode, useNodesOverview } from '@/hooks/use-remote-nodes';
import { useActiveRemoteNode } from '@/hooks/use-remote-node-store';

const RemoteNodeBadge = () => {
  const t = useTranslations('remoteNodes');
  const activeNode = useActiveRemoteNode();
  const { data: overview } = useNodesOverview();

  if (!activeNode) return null;

  const handleSelect = async (nodeId: string | null) => {
    try {
      await selectRemoteNode(nodeId);
    } catch (error) {
      reportRemoteNodeError(error);
    }
  };

  const activeSummary = overview?.nodes.find((summary) => summary.id === activeNode.id);
  const offline = activeSummary?.online === false;

  return (
    <Popover>
      <PopoverTrigger
        render={
          <button
            type="button"
            className={cn(
              'flex h-7 max-w-[180px] items-center gap-1.5 rounded px-2 text-xs',
              offline ? 'text-ui-red' : 'text-muted-foreground',
            )}
            aria-label={t('currentNode')}
          >
            <Server className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span className="truncate">{activeNode.name}</span>
          </button>
        }
      />
      <PopoverContent align="start" className="w-64">
        <p className="px-1 text-xs font-medium text-muted-foreground">{t('nodesTitle')}</p>
        <div className="flex flex-col">
          <button
            type="button"
            className="flex items-center gap-2 rounded px-1.5 py-1.5 text-left text-xs hover:bg-accent"
            onClick={() => handleSelect(null)}
          >
            <Monitor className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span className="flex-1 truncate">{t('localNode')}</span>
          </button>
          {(overview?.nodes ?? []).map((summary) => (
            <button
              key={summary.id ?? summary.name}
              type="button"
              className={cn(
                'flex items-center gap-2 rounded px-1.5 py-1.5 text-left text-xs hover:bg-accent',
                summary.id === activeNode.id && 'bg-accent',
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
            </button>
          ))}
        </div>
        <Button variant="outline" size="sm" className="w-full" onClick={() => handleSelect(null)}>
          {t('backToLocal')}
        </Button>
      </PopoverContent>
    </Popover>
  );
};

export default RemoteNodeBadge;
