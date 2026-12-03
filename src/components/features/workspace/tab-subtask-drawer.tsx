import { useState } from 'react';
import { ArrowLeft, ChevronRight, ListTree } from 'lucide-react';
import { useTranslations } from 'next-intl';
import useSWR from 'swr';
import dayjs from 'dayjs';
import { Button } from '@/components/ui/button';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from '@/components/ui/sheet';
import ChildSessionHistory from '@/components/features/workspace/child-session-history';
import useTabStore from '@/hooks/use-tab-store';
import useTabMetadataStore from '@/hooks/use-tab-metadata-store';
import { getTabAgentProviderId } from '@/lib/tab-agent-identity';
import type { ISessionChild } from '@/lib/session-children';
import type { ITab } from '@/types/terminal';

const fetchChildren = async (url: string): Promise<ISessionChild[]> => {
  const response = await fetch(url);
  if (!response.ok) throw new Error('children-read-failed');
  return response.json();
};

interface IDrawerProps { url: string; cwd?: string; title: string }

const Subtasks = ({ url, cwd, title }: IDrawerProps) => {
  const t = useTranslations();
  const [selection, setSelection] = useState<ISessionChild | null>(null);
  const { data, error, mutate } = useSWR(url, fetchChildren, { refreshInterval: 5000 });
  const selected = data?.find(child => child.jsonlPath === selection?.jsonlPath);
  return <>
    <SheetHeader className="border-b pr-14">
      <SheetTitle>{selected?.label ?? t('timeline.taskProgress')}</SheetTitle>
      <SheetDescription className="truncate">{title}{selected && ` · ${selected.id}`}</SheetDescription>
    </SheetHeader>
    {error && <div role="alert" className="flex items-center gap-2 px-4">
      {t('common.error')}<Button size="sm" variant="outline" onClick={() => void mutate()}>{t('common.retry')}</Button>
    </div>}
    {selection ? <>
      <Button size="sm" variant="ghost" className="ml-3 self-start" onClick={() => setSelection(null)}>
        <ArrowLeft />{t('common.back')}
      </Button>
      {!selected && <p role="status" className="px-4">{t('session.empty.noSession')}</p>}
      <div className={selected ? 'flex min-h-0 flex-1 flex-col' : 'hidden'}>
        <ChildSessionHistory path={selection.jsonlPath} sessionId={selection.id} cwd={cwd}
          available={!!selected} updatedAt={selected?.updatedAt ?? selection.updatedAt} />
      </div>
    </> : <div className="min-h-0 overflow-auto px-3 pb-4">
      {data?.length ? <ul className="divide-y">{data.map(child => <li key={child.jsonlPath}>
        <button type="button" className="flex w-full items-center gap-3 rounded-sm px-2 py-3 text-left hover:bg-muted" onClick={() => setSelection(child)}>
          <span className="min-w-0 flex-1">
            <span className="block break-words font-medium">{child.label}</span>
            <span className="block text-xs text-muted-foreground">
              {child.finished && `${t('notification.workStatus_completed')} · `}
              {dayjs(child.updatedAt).format('YYYY-MM-DD HH:mm:ss')}
            </span>
          </span><ChevronRight className="size-4 shrink-0" />
        </button>
      </li>)}</ul> : !error && <p role="status" className="p-2 text-muted-foreground">
        {data ? t('session.empty.noSession') : t('common.loading')}
      </p>}
    </div>}
  </>;
};

const Drawer = ({ url, cwd, title }: IDrawerProps) => {
  const t = useTranslations('timeline');
  const [open, setOpen] = useState(false);
  return <Sheet open={open} onOpenChange={setOpen}>
    <SheetTrigger aria-label={t('taskProgress')} title={t('taskProgress')}
      className="flex size-7 shrink-0 items-center justify-center rounded hover:bg-muted hover:text-foreground"
      onClick={event => event.stopPropagation()} onDoubleClick={event => event.stopPropagation()}>
      <ListTree className="size-4" />
    </SheetTrigger>
    <SheetContent side="right" className="gap-2 data-[side=right]:w-full data-[side=right]:sm:max-w-2xl"
      onClick={event => event.stopPropagation()} onDoubleClick={event => event.stopPropagation()}>
      {open && <Subtasks url={url} cwd={cwd} title={title} />}
    </SheetContent>
  </Sheet>;
};

const TabSubtaskDrawer = ({ tab }: { tab: ITab }) => {
  const live = useTabStore(state => state.tabs[tab.id]);
  const cwd = useTabMetadataStore(state => state.metadata[tab.id]?.cwd);
  if (tab.panelType !== 'claude-code' && tab.panelType !== 'codex-cli' &&
      !((tab.panelType ?? 'terminal') === 'terminal' && live?.agentProcess === true)) return null;
  const storedProvider = getTabAgentProviderId(tab);
  const provider = live?.agentProviderId ?? storedProvider;
  const storedId = tab.agentState?.sessionId ?? (provider === 'claude' ? tab.claudeSessionId : null);
  const parentId = live?.agentSessionId !== undefined ? live.agentSessionId : provider === storedProvider ? storedId : null;
  if (!parentId || (provider !== 'claude' && provider !== 'codex')) return null;
  const cache = live?.sessionMetaCache;
  const livePath = live?.agentProviderId === provider && cache?.sessionId === parentId ? cache.jsonlPath : null;
  const storedPath = provider === storedProvider && storedId === parentId
    ? tab.agentState?.jsonlPath ?? (provider === 'claude' ? tab.claudeJsonlPath : null) : null;
  const transcript = livePath || storedPath;
  if (!transcript && !cwd) return null;
  const query = new URLSearchParams({ provider, parentId });
  if (transcript) query.set('transcript', transcript);
  else if (cwd) query.set('cwd', cwd);
  return <Drawer key={`${provider}:${parentId}`} url={`/api/timeline/children?${query}`}
    cwd={transcript ? undefined : cwd} title={tab.name || tab.title || parentId} />;
};

export default TabSubtaskDrawer;
