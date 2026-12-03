import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { Bell, ChevronRight } from 'lucide-react';
import dayjs from 'dayjs';
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from '@/components/ui/sheet';
import { Button } from '@/components/ui/button';
import { useNotificationHistory } from '@/hooks/use-notification-history';
import { navigateToSession } from '@/hooks/use-session-navigation';
import { navigateToTab } from '@/hooks/use-layout';
import useTabStore from '@/hooks/use-tab-store';
import useWorkspaceStore from '@/hooks/use-workspace-store';
import { getTabAgentProviderId } from '@/lib/tab-agent-identity';
import { sessionWorkKey } from '@/lib/session-workflow';
import type { ITaskNotification } from '@/lib/task-notification';

const openSource = async (entry: ITaskNotification) => {
  if (!entry.agentSessionId) return false;
  const { workspaces, sessionWorkflow } = useWorkspaceStore.getState();
  if (sessionWorkflow.deleted?.includes(sessionWorkKey(entry.providerId, entry.agentSessionId, `tab:${entry.tabId}`))) return false;
  const live = useTabStore.getState().tabs[entry.tabId];
  if (workspaces.some((workspace) => workspace.id === entry.workspaceId)
    && live?.workspaceId === entry.workspaceId && (live.agentSessionId ?? null) === entry.agentSessionId
    && (getTabAgentProviderId(live) ?? 'claude') === entry.providerId) {
    navigateToTab(entry.workspaceId, entry.tabId);
    return true;
  }
  return navigateToSession(entry, null, !entry.workspaceDir);
};

const NotificationList = ({ onNavigate }: { onNavigate: () => void }) => {
  const t = useTranslations('notification');
  const { entries, storageFailed } = useNotificationHistory();
  const [opening, setOpening] = useState(false);
  const [failed, setFailed] = useState(false);
  const open = async (entry: ITaskNotification) => {
    setOpening(true);
    setFailed(false);
    try {
      if (await openSource(entry)) onNavigate();
      else setFailed(true);
    } catch {
      setFailed(true);
    } finally {
      setOpening(false);
    }
  };
  return (
    <div className="min-h-0 overflow-y-auto px-4 pb-4">
      {storageFailed && entries?.length === 0 && <p role="status" className="mb-2 text-sm text-muted-foreground">{t('historyUnavailable')}</p>}
      {failed && <p role="alert" className="mb-2 text-sm text-destructive">{t('sourceUnavailable')}</p>}
      {entries?.length === 0 && !storageFailed && <p className="text-sm text-muted-foreground">{t('historyEmpty')}</p>}
      <ul className="divide-y">
        {entries?.map((entry) => (
          <li key={entry.id}>
            <button type="button" disabled={opening} onClick={() => void open(entry)}
              className="flex min-h-11 w-full items-center gap-2 rounded px-2 py-3 text-left hover:bg-muted focus-visible:outline-ring">
              <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
                <span className="block font-medium">{entry.title}</span>
                <span className="mt-1 block whitespace-pre-wrap">{entry.body}</span>
                <span className="mt-1 block text-xs text-muted-foreground">
                  {entry.workspaceName || entry.workspaceId} · <time dateTime={new Date(entry.sentAt).toISOString()}>{dayjs(entry.sentAt).format('YYYY-MM-DD HH:mm')}</time>
                </span>
              </span>
              <ChevronRight aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
};

const NotificationCenter = ({ mobile = false }: { mobile?: boolean }) => {
  const t = useTranslations('notification');
  const [open, setOpen] = useState(false);
  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger render={<Button variant="ghost" size="icon" className={mobile ? 'size-11' : 'size-7'} />}
        aria-label={t('centerTitle')} title={t('centerTitle')}>
        <Bell aria-hidden="true" className="size-4" />
      </SheetTrigger>
      <SheetContent className="data-[side=right]:w-full">
        <SheetHeader><SheetTitle>{t('centerTitle')}</SheetTitle></SheetHeader>
        {open && <NotificationList onNavigate={() => setOpen(false)} />}
      </SheetContent>
    </Sheet>
  );
};

export default NotificationCenter;
