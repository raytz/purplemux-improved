import { useState, useCallback, useMemo, useRef, useEffect } from 'react';
import { withBase } from "@/lib/base-path";
import { useTranslations } from 'next-intl';
import {
  ChevronsLeft,
  ChevronsRight,
  Plus,
  FolderPlus,
  Settings,
  LogOut,
  Search,
  X,
} from 'lucide-react';
import useTabStore from '@/hooks/use-tab-store';
import useTouchDrag from '@/hooks/use-touch-drag';
import useContainedTouchScroll from '@/hooks/use-contained-touch-scroll';
import { useNotificationCount, NotificationPanel } from '@/components/features/workspace/notification-sheet';
import AppLogo from '@/components/layout/app-logo';
import ShortcutKey from '@/components/shortcut-key';
import useShortcutHints from '@/hooks/use-shortcut-hints';
import { useRouter } from 'next/router';
import { cn } from '@/lib/utils';
import useWorkspaceExpansion from '@/hooks/use-workspace-expansion';
import { searchWorkspaces } from '@/lib/workspace-search';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog';
import type { ITab, IWorkspace, IWorkspaceGroup } from '@/types/terminal';
import useWorkspaceStore from '@/hooks/use-workspace-store';
import useSessionNavigation, { getSessionNavigationGroupId, toggleSessionNavigationGroup } from '@/hooks/use-session-navigation';
import WorkspaceItem from '@/components/features/workspace/workspace-item';
import CreateWorkspaceDialog from '@/components/features/workspace/create-workspace-dialog';
import DeleteWorkspaceDialog from '@/components/features/workspace/delete-workspace-dialog';
import WorkspaceGroupHeader from '@/components/features/workspace/workspace-group-header';
import dynamic from 'next/dynamic';

const SettingsDialog = dynamic(
  () => import('@/components/features/workspace/settings-dialog'),
  { ssr: false },
);
const CheatSheetDialog = dynamic(
  () => import('@/components/features/shortcuts/cheat-sheet-dialog'),
  { ssr: false },
);
import { useSelectWorkspace } from '@/hooks/use-sidebar-actions';
import useSidebarItems from '@/hooks/use-sidebar-items';
import { useIsRemoteModeStable } from '@/hooks/use-remote-node-context';
import useWorkspaceLayouts from '@/hooks/use-workspace-layouts';
import useWebviewStore from '@/hooks/use-webview-store';
import IconRenderer from '@/components/features/settings/icon-renderer';
import SidebarRateLimits from '@/components/layout/sidebar-rate-limits';
import SidebarNodes from '@/components/layout/sidebar-nodes';
import isElectron from '@/hooks/use-is-electron';

const MIN_WIDTH = 160;
const MAX_WIDTH = 480;

const handleLogout = async () => {
  await fetch('/api/auth/logout', { method: 'POST' });
  window.location.href = withBase('/login');
};

const Sidebar = () => {
  const onTouchDragStart = useTouchDrag();
  const touchScrollRef = useContainedTouchScroll();
  const t = useTranslations('sidebar');
  const tc = useTranslations('common');
  const router = useRouter();
  const workspaces = useWorkspaceStore((s) => s.workspaces);
  const groups = useWorkspaceStore((s) => s.groups);
  const activeWorkspaceId = useWorkspaceStore((s) => s.activeWorkspaceId);
  const [workspaceQuery, setWorkspaceQuery] = useState('');
  const searchResult = useMemo(() => searchWorkspaces(workspaces, workspaceQuery), [workspaces, workspaceQuery]);
  const revealedWorkspaceId = useSessionNavigation((s) => s.revealedWorkspaceId);
  const revealedGroupId = useMemo(() => getSessionNavigationGroupId(
    workspaces, revealedWorkspaceId === activeWorkspaceId ? revealedWorkspaceId : null,
  ), [workspaces, revealedWorkspaceId, activeWorkspaceId]);
  const { visibility: workspaceVisibility, toggleWorkspace } = useWorkspaceExpansion(workspaces, activeWorkspaceId, !!searchResult);
  const collapsed = useWorkspaceStore((s) => s.sidebarCollapsed);
  const width = useWorkspaceStore((s) => s.sidebarWidth);
  const isLoading = useWorkspaceStore((s) => s.isLoading);
  const hasBusy = useTabStore((s) => {
    for (const t of Object.values(s.tabs)) {
      if (t.cliState === 'busy') return true;
    }
    return false;
  });
  const { attentionCount, busyCount } = useNotificationCount();
  const sessionsBadge = attentionCount + busyCount;
  const selectWorkspace = useSelectWorkspace();
  const { items: sidebarItems } = useSidebarItems();
  const isRemote = useIsRemoteModeStable();
  // The webview layer is not mounted in remote mode, so an external item would
  // blank the content area without anything taking its place.
  const visibleSidebarItems = useMemo(
    () => sidebarItems.filter((item) => !(isRemote && (item.url.startsWith('http://') || item.url.startsWith('https://')))),
    [sidebarItems, isRemote],
  );
  const activeWebviewId = useWebviewStore((s) => s.activeId);
  const workspaceLayouts = useWorkspaceLayouts();
  const workspaceTabs = useMemo(() => {
    const map: Record<string, ITab[]> = {};
    for (const [wsId, panes] of Object.entries(workspaceLayouts)) {
      map[wsId] = panes.flatMap((pane) => [...pane.tabs].sort((a, b) => a.order - b.order));
    }
    return map;
  }, [workspaceLayouts]);

  const settingsOpen = useWorkspaceStore((s) => s.isSettingsDialogOpen);
  const setSettingsOpen = useWorkspaceStore((s) => s.setSettingsDialogOpen);
  const storedSidebarTab = useWorkspaceStore((s) => s.sidebarTab);
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  const sidebarTab = mounted ? storedSidebarTab : 'workspace';

  const handleSidebarTabChange = useCallback((v: string) => {
    useWorkspaceStore.getState().setSidebarTab(v as 'workspace' | 'sessions');
  }, []);
  const showShortcuts = useShortcutHints();

  useEffect(() => {
    if (workspaces.length === 0) {
      useWorkspaceStore.getState().fetchWorkspaces();
    }
  }, [workspaces.length]);

  useEffect(() => {
    const handler = () => setSettingsOpen(true);
    window.addEventListener('open-settings', handler);
    return () => window.removeEventListener('open-settings', handler);
  }, [setSettingsOpen]);

  const [createWorkspaceOpen, setCreateWorkspaceOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<IWorkspace | null>(null);
  const [deletingIds, setDeletingIds] = useState<Set<string>>(new Set());
  const [fadingOutIds, setFadingOutIds] = useState<Set<string>>(new Set());
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [draggedGroupId, setDraggedGroupId] = useState<string | null>(null);
  const [groupDropTarget, setGroupDropTarget] = useState<{ id: string; edge: 'before' | 'after' } | null>(null);
  const [dropTarget, setDropTarget] = useState<{
    position: number;
    groupId: string | null;
    edge: 'before' | 'after' | 'group-start';
  } | null>(null);

  const [isDragging, setIsDragging] = useState(false);
  const isResizing = useRef(false);
  const startX = useRef(0);
  const startWidth = useRef(width);

  const handleResizeStart = useCallback(
    (e: React.MouseEvent) => {
      e.preventDefault();
      isResizing.current = true;
      setIsDragging(true);
      startX.current = e.clientX;
      startWidth.current = width;

      const handleMouseMove = (ev: MouseEvent) => {
        if (!isResizing.current) return;
        const delta = ev.clientX - startX.current;
        const newWidth = Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, startWidth.current + delta));
        lastWidth = newWidth;
        useWorkspaceStore.getState().setSidebarWidth(newWidth);
      };

      let lastWidth = startWidth.current;

      const handleMouseUp = () => {
        isResizing.current = false;
        setIsDragging(false);
        document.removeEventListener('mousemove', handleMouseMove);
        document.removeEventListener('mouseup', handleMouseUp);
        document.body.style.cursor = '';
        document.body.style.userSelect = '';
        useWorkspaceStore.getState().saveSidebarWidth(lastWidth);
      };

      document.addEventListener('mousemove', handleMouseMove);
      document.addEventListener('mouseup', handleMouseUp);
      document.body.style.cursor = 'col-resize';
      document.body.style.userSelect = 'none';
    },
    [width],
  );

  const handleCreateWorkspace = useCallback(async (directory: string) => {
    const name = directory.split('/').filter(Boolean).pop() || directory;
    const ws = await useWorkspaceStore.getState().createWorkspace(directory, name);
    if (ws) {
      selectWorkspace(ws.id);
    }
    return !!ws;
  }, [selectWorkspace]);

  const handleCreateGroup = useCallback(async () => {
    const defaultName = t('defaultGroupName');
    await useWorkspaceStore.getState().createGroup(defaultName);
  }, [t]);

  const handleRenameGroup = useCallback((groupId: string, name: string) => {
    useWorkspaceStore.getState().renameGroup(groupId, name);
  }, []);

  const handleToggleGroup = useCallback((groupId: string) => {
    toggleSessionNavigationGroup(groupId);
  }, []);

  const handleUngroup = useCallback((groupId: string) => {
    useWorkspaceStore.getState().ungroupGroup(groupId);
  }, []);

  const handleDeleteRequest = useCallback(
    (workspaceId: string) => {
      const ws = workspaces.find((w) => w.id === workspaceId);
      if (ws) setDeleteTarget(ws);
    },
    [workspaces],
  );

  const handleDeleteConfirm = useCallback(async () => {
    if (!deleteTarget) return false;

    const { id } = deleteTarget;
    setDeletingIds((prev) => new Set(prev).add(id));

    const store = useWorkspaceStore.getState();
    try {
      const success = await store.deleteWorkspace(id);

      if (!success) return false;

      if (id === activeWorkspaceId) {
        const idx = workspaces.findIndex((w) => w.id === id);
        const adjacent = workspaces[idx + 1] || workspaces[idx - 1];
        if (adjacent) selectWorkspace(adjacent.id);
      }

      setFadingOutIds((prev) => new Set(prev).add(id));
      await new Promise<void>((resolve) => setTimeout(resolve, 150));

      store.removeWorkspace(id);
      setFadingOutIds((prev) => {
        const next = new Set(prev);
        next.delete(id);
        return next;
      });

      if (workspaces.length <= 1) {
        store.fetchWorkspaces();
      }
      return true;
    } finally {
      setDeletingIds((prev) => {
        const next = new Set(prev);
        next.delete(id);
        return next;
      });
    }
  }, [deleteTarget, activeWorkspaceId, workspaces, selectWorkspace]);

  const handleRename = useCallback(
    (workspaceId: string, name: string) => {
      useWorkspaceStore.getState().renameWorkspace(workspaceId, name);
    },
    [],
  );

  const handleDragStart = useCallback((e: React.DragEvent, index: number) => {
    setDraggedGroupId(null);
    setGroupDropTarget(null);
    setDragIndex(index);
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', String(index));
    requestAnimationFrame(() => {
      (e.target as HTMLElement).style.opacity = '0.4';
    });
  }, []);

  const handleDragEnd = useCallback((e: React.DragEvent) => {
    (e.target as HTMLElement).style.opacity = '';
    setDragIndex(null);
    setDropTarget(null);
    setDraggedGroupId(null);
    setGroupDropTarget(null);
  }, []);

  const handleGroupDragStart = useCallback((e: React.DragEvent, groupId: string) => {
    e.stopPropagation();
    setDragIndex(null);
    setDropTarget(null);
    setDraggedGroupId(groupId);
    setGroupDropTarget(null);
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('application/x-purplemux-workspace-group', groupId);
  }, []);

  const handleGroupDragOver = useCallback((e: React.DragEvent, groupId: string) => {
    if (!draggedGroupId) return;
    e.preventDefault();
    e.stopPropagation();
    e.dataTransfer.dropEffect = 'move';
    if (groupId === draggedGroupId) {
      setGroupDropTarget(null);
      return;
    }
    const rect = e.currentTarget.getBoundingClientRect();
    setGroupDropTarget({ id: groupId, edge: e.clientY < rect.top + rect.height / 2 ? 'before' : 'after' });
  }, [draggedGroupId]);

  const handleGroupDrop = useCallback((e: React.DragEvent) => {
    if (!draggedGroupId) return;
    e.preventDefault();
    e.stopPropagation();
    if (groupDropTarget) {
      const store = useWorkspaceStore.getState();
      const from = store.groups.findIndex((group) => group.id === draggedGroupId);
      const target = store.groups.findIndex((group) => group.id === groupDropTarget.id);
      if (from >= 0 && target >= 0) {
        const insertion = target + (groupDropTarget.edge === 'after' ? 1 : 0);
        const to = from < insertion ? insertion - 1 : insertion;
        if (from !== to) store.reorderGroups(from, to);
      }
    }
    setDraggedGroupId(null);
    setGroupDropTarget(null);
  }, [draggedGroupId, groupDropTarget]);

  const handleWsDragOver = useCallback(
    (e: React.DragEvent, position: number, groupId: string | null) => {
      if (dragIndex === null) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
      const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
      const midpoint = rect.top + rect.height / 2;
      const edge: 'before' | 'after' = e.clientY < midpoint ? 'before' : 'after';
      setDropTarget({ position, groupId, edge });
    },
    [dragIndex],
  );

  const handleGroupHeaderDragOver = useCallback(
    (e: React.DragEvent, firstWsPosition: number, groupId: string) => {
      if (dragIndex === null) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
      setDropTarget({ position: firstWsPosition, groupId, edge: 'group-start' });
    },
    [dragIndex],
  );

  const handleUngroupedAreaDragOver = useCallback(
    (e: React.DragEvent, lastPosition: number) => {
      if (dragIndex === null) return;
      if (e.target !== e.currentTarget) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
      setDropTarget({ position: lastPosition, groupId: null, edge: 'after' });
    },
    [dragIndex],
  );

  const handleWsDrop = useCallback(
    (e: React.DragEvent) => {
      if (draggedGroupId) return;
      e.preventDefault();
      e.stopPropagation();
      if (dragIndex === null || !dropTarget) {
        setDragIndex(null);
        setDropTarget(null);
        return;
      }
      const insertBefore =
        dropTarget.edge === 'before' || dropTarget.edge === 'group-start'
          ? dropTarget.position
          : dropTarget.position + 1;
      const finalIdx = dragIndex < insertBefore ? insertBefore - 1 : insertBefore;
      const current = useWorkspaceStore.getState().workspaces[dragIndex];
      const groupChanged =
        current && (current.groupId ?? null) !== (dropTarget.groupId ?? null);
      if (finalIdx !== dragIndex || groupChanged) {
        useWorkspaceStore
          .getState()
          .reorderWorkspaces(dragIndex, finalIdx, dropTarget.groupId);
      }
      setDragIndex(null);
      setDropTarget(null);
    },
    [dragIndex, dropTarget, draggedGroupId],
  );

  const handleToggleCollapse = useCallback(() => {
    useWorkspaceStore.getState().toggleSidebar();
  }, []);

  const isNavActive = (path: string) => router.pathname.startsWith(path);

  type TRenderEntry = { ws: IWorkspace; flatIdx: number };
  type TRenderSection =
    | { type: 'group'; group: IWorkspaceGroup; workspaces: TRenderEntry[]; firstWsPosition: number }
    | { type: 'ungrouped'; workspaces: TRenderEntry[]; lastPosition: number };

  const renderedSections = useMemo<TRenderSection[]>(() => {
    const byGroup = new Map<string, TRenderEntry[]>();
    const ungrouped: TRenderEntry[] = [];
    workspaces.forEach((ws, flatIdx) => {
      const gid = ws.groupId ?? null;
      if (gid && groups.some((g) => g.id === gid)) {
        const list = byGroup.get(gid) ?? [];
        list.push({ ws, flatIdx });
        byGroup.set(gid, list);
      } else {
        ungrouped.push({ ws, flatIdx });
      }
    });

    const sections: TRenderSection[] = [];
    for (const g of groups) {
      const list = byGroup.get(g.id) ?? [];
      const firstWsPosition = list[0]?.flatIdx ?? workspaces.length;
      sections.push({ type: 'group', group: g.id === revealedGroupId ? { ...g, collapsed: false } : g, workspaces: list, firstWsPosition });
    }
    sections.push({
      type: 'ungrouped',
      workspaces: ungrouped,
      lastPosition: ungrouped.length > 0 ? ungrouped[ungrouped.length - 1].flatIdx : workspaces.length - 1,
    });
    return sections;
  }, [workspaces, groups, revealedGroupId]);

  const renderWorkspaceRow = (entry: TRenderEntry) => {
    const { ws, flatIdx } = entry;
    if (!(searchResult ?? workspaceVisibility).visibleIds.has(ws.id)) return null;
    const isDropBefore =
      dropTarget?.position === flatIdx &&
      dropTarget.edge === 'before' &&
      dragIndex !== null &&
      dragIndex !== flatIdx;
    const isDropAfter =
      dropTarget?.position === flatIdx &&
      dropTarget.edge === 'after' &&
      dragIndex !== null &&
      dragIndex !== flatIdx;

    return (
      <div
        key={ws.id}
        onTouchStartCapture={onTouchDragStart}
        draggable={!searchResult}
        onDragStart={(e) => handleDragStart(e, flatIdx)}
        onDragEnd={handleDragEnd}
        onDragOver={searchResult ? undefined : (e) => handleWsDragOver(e, flatIdx, ws.groupId ?? null)}
        onDrop={searchResult ? undefined : handleWsDrop}
        style={{
          opacity: fadingOutIds.has(ws.id) ? 0 : undefined,
          transition: 'opacity 150ms ease-out',
          borderTop: isDropBefore ? '2px solid var(--focus-indicator)' : undefined,
          borderBottom: isDropAfter ? '2px solid var(--focus-indicator)' : undefined,
        }}
      >
        <WorkspaceItem
          workspace={ws}
          isActive={ws.id === activeWorkspaceId && router.pathname === '/' && !activeWebviewId}
          isDeleting={deletingIds.has(ws.id)}
          childrenExpanded={workspaceVisibility.parentIds.has(ws.id) ? (searchResult ?? workspaceVisibility).expandedIds.has(ws.id) : undefined}
          onToggleExpanded={searchResult ? undefined : toggleWorkspace}
          shortcutLabel={flatIdx < 8 ? `⌘${flatIdx + 1}` : flatIdx === workspaces.length - 1 ? '⌘9' : undefined}
          showShortcut={showShortcuts}
          tabs={workspaceTabs[ws.id]}
          onSelect={selectWorkspace}
          onRename={handleRename}
          onDelete={handleDeleteRequest}
        />
      </div>
    );
  };

  return (
    <div className="relative flex shrink-0">
      <div
        ref={touchScrollRef}
        className="workspace-sidebar region-typography-sidebar flex shrink-0 flex-col overflow-hidden border-r border-sidebar-border bg-sidebar font-sans"
        suppressHydrationWarning
        style={{
          width: isLoading ? 'var(--initial-sb-w, 200px)' : (collapsed ? 0 : width),
          minWidth: isLoading ? 'var(--initial-sb-mw, 160px)' : (collapsed ? 0 : MIN_WIDTH),
          maxWidth: MAX_WIDTH,
          borderRightStyle: collapsed ? 'none' : undefined,
          transition: isDragging ? 'none' : 'width 200ms ease, min-width 200ms ease',
        }}
        role="navigation"
        aria-label={t('workspaceList')}
      >
        <div
          className="relative z-[60] flex min-h-12 shrink-0 items-center justify-between gap-2 border-b border-sidebar-border px-3 py-2 pl-traffic-light"
          {...(isElectron ? { style: { WebkitAppRegion: 'drag' } as React.CSSProperties } : {})}
        >
          <AppLogo shimmer={hasBusy} className="pointer-events-none min-w-0 [&>span]:truncate" />
          <div
            className="flex items-center gap-0.5"
            {...(isElectron ? { style: { WebkitAppRegion: 'no-drag' } as React.CSSProperties } : {})}
          >
            <AlertDialog>
              <AlertDialogTrigger
                render={
                  <button
                    className="flex h-7 w-7 items-center justify-center rounded text-muted-foreground transition-colors hover:bg-sidebar-accent"
                    aria-label={tc('logout')}
                  />
                }
              >
                <LogOut className="h-3.5 w-3.5" />
              </AlertDialogTrigger>
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>{tc('logout')}</AlertDialogTitle>
                  <AlertDialogDescription>
                    {tc('logoutConfirm')}
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel>{tc('cancel')}</AlertDialogCancel>
                  <AlertDialogAction onClick={handleLogout}>{tc('logout')}</AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          </div>
        </div>

        <SidebarNodes />

        <div className="shrink-0 px-3 pb-2 pt-3">
          <Tabs
            value={sidebarTab}
            onValueChange={handleSidebarTabChange}
            className="gap-0"
          >
            <TabsList className="min-h-9 w-full border border-sidebar-border/50 group-data-horizontal/tabs:h-auto">
              <TabsTrigger value="workspace" className="relative h-auto min-h-7 min-w-0 flex-1 px-2 text-xs group-data-[variant=default]/tabs-list:data-active:shadow-none">
                <span className="truncate">{t('workspaceTab')}</span>
                {sidebarTab !== 'workspace' && (
                  <ShortcutKey
                    mac="⌘⇧B"
                    other="^⇧B"
                    className={cn(
                      'absolute -right-0.5 -top-1.5 rounded bg-muted px-1 py-0.5 text-[10px] font-medium leading-none text-muted-foreground transition-opacity duration-200 pointer-events-none',
                      showShortcuts ? 'opacity-100' : 'opacity-0',
                    )}
                  />
                )}
              </TabsTrigger>
              <TabsTrigger value="sessions" className="relative h-auto min-h-7 min-w-0 flex-1 px-2 text-xs group-data-[variant=default]/tabs-list:data-active:shadow-none">
                <span className="truncate">{t('sessionsTab')}</span>
                {sessionsBadge > 0 && (
                  <span className="ml-1 inline-flex h-3.5 min-w-3.5 items-center justify-center rounded bg-[var(--ui-coral)] px-0.5 text-[9px] font-medium leading-none text-white">
                    {sessionsBadge}
                  </span>
                )}
                {sidebarTab !== 'sessions' && (
                  <ShortcutKey
                    mac="⌘⇧B"
                    other="^⇧B"
                    className={cn(
                      'absolute -right-0.5 -top-1.5 rounded bg-muted px-1 py-0.5 text-[10px] font-medium leading-none text-muted-foreground transition-opacity duration-200 pointer-events-none',
                      showShortcuts ? 'opacity-100' : 'opacity-0',
                    )}
                  />
                )}
              </TabsTrigger>
            </TabsList>
          </Tabs>
          {sidebarTab === 'workspace' && <div className="relative mt-3">
            <Search aria-hidden="true" className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={workspaceQuery}
              onChange={(event) => setWorkspaceQuery(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Escape' && !event.nativeEvent.isComposing) {
                  event.stopPropagation();
                  setWorkspaceQuery('');
                }
              }}
              placeholder={t('searchWorkspaces')}
              aria-label={t('searchWorkspaces')}
              className="h-auto min-h-9 border-sidebar-border bg-background/70 py-2 pl-8 pr-8 text-xs shadow-none"
            />
            {workspaceQuery && <Button variant="ghost" size="icon" className="absolute right-0.5 top-1/2 h-7 w-7 -translate-y-1/2 text-muted-foreground" aria-label={t('clearSearch')} onClick={() => setWorkspaceQuery('')}>
              <X className="h-3.5 w-3.5" />
            </Button>}
          </div>}
        </div>

        {sidebarTab === 'workspace' ? (
          <div
            className="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain px-2 pb-3 pt-1"
            style={{ scrollbarWidth: 'none' }}
            onDragOver={(e) => {
              if (searchResult || dragIndex === null) return;
              e.preventDefault();
              e.dataTransfer.dropEffect = 'move';
            }}
          >
            {!isLoading && workspaces.length === 0 && (
              <div className="flex flex-col items-center gap-2 p-4">
                <span className="text-xs text-muted-foreground">
                  {t('noWorkspaces')}
                </span>
              </div>
            )}
            {searchResult?.visibleIds.size === 0 && workspaces.length > 0 && <p className="px-3 py-6 text-center text-xs text-muted-foreground" role="status">{t('noMatchingWorkspaces')}</p>}

            {renderedSections.map((section) => {
              if (section.type === 'group') {
                if (searchResult && !section.workspaces.some(({ ws }) => searchResult.visibleIds.has(ws.id))) return null;
                const group = searchResult ? { ...section.group, collapsed: false } : section.group;
                return (
                  <div
                    key={`group-${section.group.id}`}
                    onDragOver={searchResult ? undefined : (e) => handleGroupDragOver(e, section.group.id)}
                    onDrop={searchResult ? undefined : handleGroupDrop}
                    onDragLeave={(e) => {
                      if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setGroupDropTarget(null);
                    }}
                    style={{
                      opacity: draggedGroupId === section.group.id ? 0.4 : undefined,
                      borderTop: groupDropTarget?.id === section.group.id && groupDropTarget.edge === 'before' ? '2px solid var(--focus-indicator)' : undefined,
                      borderBottom: groupDropTarget?.id === section.group.id && groupDropTarget.edge === 'after' ? '2px solid var(--focus-indicator)' : undefined,
                    }}
                  >
                    <div
                      onDragOver={searchResult ? undefined : (e) =>
                        handleGroupHeaderDragOver(e, section.firstWsPosition, section.group.id)
                      }
                      onDrop={searchResult ? undefined : handleWsDrop}
                      style={{
                        borderBottom:
                          dropTarget?.edge === 'group-start' && dropTarget.groupId === section.group.id
                            ? '2px solid var(--focus-indicator)'
                            : undefined,
                      }}
                    >
                      <WorkspaceGroupHeader
                        group={group}
                        count={searchResult ? section.workspaces.filter(({ ws }) => searchResult.visibleIds.has(ws.id)).length : section.workspaces.length}
                        onToggle={searchResult ? () => {} : handleToggleGroup}
                        onRename={handleRenameGroup}
                        onUngroup={handleUngroup}
                        onDragStart={(e) => handleGroupDragStart(e, section.group.id)}
                        onDragEnd={handleDragEnd}
                        draggable={!searchResult}
                      />
                    </div>
                    {!group.collapsed &&
                      section.workspaces.map((entry) => renderWorkspaceRow(entry))}
                    {!group.collapsed && section.workspaces.length === 0 && (
                      <div
                        className={cn(
                          'flex h-6 items-center px-3 text-[11px] italic text-muted-foreground/50',
                          dragIndex !== null &&
                            dropTarget?.edge === 'group-start' &&
                            dropTarget.groupId === section.group.id &&
                            'border-b-2 border-[var(--focus-indicator)]',
                        )}
                        onDragOver={(e) =>
                          handleGroupHeaderDragOver(e, section.firstWsPosition, section.group.id)
                        }
                        onDrop={handleWsDrop}
                      >
                        {t('emptyGroup')}
                      </div>
                    )}
                  </div>
                );
              }
              return (
                <div
                  key="ungrouped"
                  className="min-h-[8px]"
                  onDragOver={searchResult ? undefined : (e) =>
                    handleUngroupedAreaDragOver(e, section.lastPosition)
                  }
                  onDrop={searchResult ? undefined : handleWsDrop}
                >
                  {section.workspaces.map((entry) => renderWorkspaceRow(entry))}
                </div>
              );
            })}
          </div>
        ) : (
          <NotificationPanel workspaceLayouts={workspaceLayouts} className="px-2 pt-2 pb-2" />
        )}

        <div className="shrink-0 border-t border-sidebar-border">
          {sidebarTab === 'workspace' && (
            <div className="relative mx-2 my-1 flex min-h-10 items-stretch">
              <button
                className="flex min-w-0 flex-1 items-center gap-2 px-3 text-sm text-muted-foreground transition-colors hover:bg-sidebar-accent disabled:opacity-50"
                onClick={() => setCreateWorkspaceOpen(true)}
                aria-label={t('addWorkspace')}
              >
                <Plus className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">{t('newWorkspace')}</span>
              </button>
              <ShortcutKey
                mac="⌘N"
                other="^N"
                className={cn(
                  'pointer-events-none absolute right-9 top-1/2 -translate-y-1/2 rounded bg-muted px-1 py-0.5 text-[10px] font-medium leading-none text-muted-foreground transition-opacity duration-200',
                  showShortcuts ? 'opacity-100' : 'opacity-0',
                )}
              />
              <button
                className="flex w-9 shrink-0 items-center justify-center text-muted-foreground transition-colors hover:bg-sidebar-accent"
                onClick={handleCreateGroup}
                aria-label={t('newGroup')}
                title={t('newGroup')}
              >
                <FolderPlus className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          <SidebarRateLimits />

          <div className="flex items-center justify-between px-2 pb-2">
            <div className="flex items-center gap-0.5">
              {visibleSidebarItems.map((item) => {
                const isExternal = item.url.startsWith('http://') || item.url.startsWith('https://');
                const isActive = isExternal
                  ? activeWebviewId === item.id
                  : isNavActive(item.url) && !activeWebviewId;
                const shortcutMap: Record<string, { mac: string; other: string }> = {
                  'builtin-notes': { mac: '⌘⇧E', other: '^⇧E' },
                  'builtin-stats': { mac: '⌘⇧U', other: '^⇧U' },
                };
                const shortcut = shortcutMap[item.id];
                return (
                  <div key={item.id} className="relative">
                    <button
                      className={cn(
                        'flex h-7 w-7 items-center justify-center rounded transition-colors hover:bg-sidebar-accent',
                        isActive ? 'text-foreground' : 'text-muted-foreground',
                      )}
                      onClick={() => {
                        if (isExternal) {
                          useWebviewStore.getState().open(item.id, item.url, item.name);
                        } else {
                          useWebviewStore.getState().hide();
                          router.push(item.url);
                        }
                      }}
                      aria-label={item.name}
                      title={item.name}
                    >
                      <IconRenderer name={item.icon} className="h-3.5 w-3.5" />
                    </button>
                    {shortcut && (
                      <ShortcutKey
                        mac={shortcut.mac}
                        other={shortcut.other}
                        className={cn(
                          'absolute -right-0.5 -top-1.5 rounded bg-muted px-1 py-0.5 text-[10px] font-medium leading-none text-muted-foreground transition-opacity duration-200 pointer-events-none',
                          showShortcuts ? 'opacity-100' : 'opacity-0',
                        )}
                      />
                    )}
                  </div>
                );
              })}
              <div className="relative">
                <button
                  className="flex h-7 w-7 items-center justify-center rounded text-muted-foreground transition-colors hover:bg-sidebar-accent"
                  onClick={() => setSettingsOpen(true)}
                  aria-label={tc('settings')}
                >
                  <Settings className="h-3.5 w-3.5" />
                </button>
                <ShortcutKey
                  mac="⌘,"
                  other="^,"
                  className={cn(
                    'absolute -right-0.5 -top-1.5 rounded bg-muted px-1 py-0.5 text-[10px] font-medium leading-none text-muted-foreground transition-opacity duration-200 pointer-events-none',
                    showShortcuts ? 'opacity-100' : 'opacity-0',
                  )}
                />
              </div>
            </div>
            <div className="relative">
              <button
                className="flex h-7 w-7 items-center justify-center rounded text-muted-foreground transition-colors hover:bg-sidebar-accent"
                onClick={handleToggleCollapse}
                aria-label={t('collapseSidebar')}
              >
                <ChevronsLeft className="h-3.5 w-3.5" />
              </button>
              <ShortcutKey
                mac="⌘B"
                other="^B"
                className={cn(
                  'absolute -right-0.5 -top-1.5 rounded bg-muted px-1 py-0.5 text-[10px] font-medium leading-none text-muted-foreground transition-opacity duration-200 pointer-events-none',
                  showShortcuts ? 'opacity-100' : 'opacity-0',
                )}
              />
            </div>
          </div>
        </div>
      </div>

      {!collapsed && (
        <div
          className="group relative shrink-0"
          style={{
            width: '6px',
            marginLeft: '-3px',
            marginRight: '-3px',
            cursor: 'col-resize',
            zIndex: 10,
          }}
          onMouseDown={handleResizeStart}
          onKeyDown={(e) => {
            const step = e.shiftKey ? 20 : 4;
            if (e.key === 'ArrowLeft') {
              e.preventDefault();
              const newWidth = Math.max(MIN_WIDTH, width - step);
              useWorkspaceStore.getState().setSidebarWidth(newWidth);
            } else if (e.key === 'ArrowRight') {
              e.preventDefault();
              const newWidth = Math.min(MAX_WIDTH, width + step);
              useWorkspaceStore.getState().setSidebarWidth(newWidth);
            }
          }}
          onKeyUp={(e) => {
            if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
              useWorkspaceStore.getState().saveSidebarWidth(useWorkspaceStore.getState().sidebarWidth);
            }
          }}
          role="separator"
          aria-orientation="vertical"
          aria-valuenow={width}
          aria-valuemin={MIN_WIDTH}
          aria-valuemax={MAX_WIDTH}
          tabIndex={0}
          suppressHydrationWarning
        >
          <div className="absolute left-1/2 top-0 h-full w-px -translate-x-1/2 bg-border transition-colors group-hover:bg-muted-foreground/50 group-active:bg-muted-foreground" />
        </div>
      )}

      {collapsed && (
        <div className="flex w-8 shrink-0 flex-col border-r border-sidebar-border bg-sidebar">
          <button
            className="flex flex-1 items-center justify-center text-muted-foreground transition-colors hover:bg-sidebar-accent"
            onClick={handleToggleCollapse}
            aria-label={t('expandSidebar')}
            aria-expanded="false"
          >
            <ChevronsRight className="h-4 w-4" />
          </button>
        </div>
      )}

      {settingsOpen && <SettingsDialog open={settingsOpen} onOpenChange={setSettingsOpen} />}
      {createWorkspaceOpen && <CreateWorkspaceDialog
        open={createWorkspaceOpen}
        onOpenChange={setCreateWorkspaceOpen}
        onSubmit={handleCreateWorkspace}
        initialDirectory={workspaces.find((workspace) => workspace.id === activeWorkspaceId)?.directories[0]}
      />}
      <CheatSheetDialog />

      {deleteTarget && <DeleteWorkspaceDialog
        key={deleteTarget.id} workspace={deleteTarget}
        onClose={() => setDeleteTarget(null)} onDeleteProject={handleDeleteConfirm}
      />}
    </div>
  );
};

export default Sidebar;
