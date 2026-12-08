import { useEffect, useMemo, type Ref } from 'react';
import { useTranslations } from 'next-intl';
import { FolderCode, GitCompareArrows } from 'lucide-react';
import Spinner from '@/components/ui/spinner';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import type { TLayoutNode } from '@/types/terminal';
import { collectPanes } from '@/hooks/use-layout';
import useTabMetadataStore from '@/hooks/use-tab-metadata-store';
import useConfigStore from '@/hooks/use-config-store';
import useIsMac from '@/hooks/use-is-mac';
import useShortcutHints from '@/hooks/use-shortcut-hints';
import { useResolvedKey } from '@/hooks/use-keybindings-store';
import { formatHotkeyForDisplay } from '@/lib/keyboard-shortcuts';
import ShortcutKey from '@/components/shortcut-key';
import isElectron from '@/hooks/use-is-electron';
import SystemResources from '@/components/layout/system-resources';
import RemoteNodeBadge from '@/components/layout/remote-node-badge';
import NotificationCenter from '@/components/features/workspace/notification-center';
import { buildEditorUrl, isSafeEditorTarget, canOpenEditorTarget } from '@/lib/editor-url';
import { openEditorTarget } from '@/lib/open-editor';
import { EditorIcon } from '@/components/icons/editor-icons';
import { useIsRemoteModeStable } from '@/hooks/use-remote-node-context';
import useGitStatusStore, {
  formatGitStatusSummary,
  getGitStatusIndicators,
} from '@/hooks/use-git-status-store';
import type { TGitStatusIndicatorTone } from '@/hooks/use-git-status-store';

const GIT_STATUS_REFRESH_MS = 15_000;

const EqualizeIcon = ({ className }: { className?: string }) => (
  <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <line x1="8" y1="4" x2="8" y2="20" />
    <line x1="16" y1="4" x2="16" y2="20" />
  </svg>
);

const SplitVerticalIcon = ({ className }: { className?: string }) => (
  <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <rect x="3" y="3" width="18" height="18" rx="2" />
    <line x1="12" y1="3" x2="12" y2="21" />
  </svg>
);

const SplitHorizontalIcon = ({ className }: { className?: string }) => (
  <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <rect x="3" y="3" width="18" height="18" rx="2" />
    <line x1="3" y1="12" x2="21" y2="12" />
  </svg>
);

interface IContentHeaderProps {
  ref?: Ref<HTMLDivElement>;
  inline?: boolean;
  activePaneId: string | null;
  root: TLayoutNode;
  paneCount: number;
  canSplit: boolean;
  isSplitting: boolean;
  onSplitPane: (paneId: string, orientation: 'horizontal' | 'vertical') => void;
  onEqualizeRatios: () => void;
  isGitPanelOpen: boolean;
  onToggleGitPanel: () => void;
}

const gitIndicatorToneClass: Record<TGitStatusIndicatorTone, string> = {
  dirty: 'text-muted-foreground/75',
  sync: 'text-muted-foreground/75',
  stash: 'text-muted-foreground/65',
};

const ContentHeader = ({
  ref,
  inline = false,
  activePaneId,
  root,
  paneCount,
  canSplit,
  isSplitting,
  onSplitPane,
  onEqualizeRatios,
  isGitPanelOpen,
  onToggleGitPanel,
}: IContentHeaderProps) => {
  const t = useTranslations('terminal');
  const isMac = useIsMac();
  const mod = isMac ? '⌘' : 'Ctrl+';
  const showShortcuts = useShortcutHints();
  const splitRightKey = useResolvedKey('pane.split_right');
  const splitDownKey = useResolvedKey('pane.split_down');
  const splitRightDisplay = splitRightKey ? formatHotkeyForDisplay(splitRightKey) : null;
  const splitDownDisplay = splitDownKey ? formatHotkeyForDisplay(splitDownKey) : null;

  const panes = collectPanes(root);
  const focusedPane = panes.find((p) => p.id === activePaneId) ?? panes[0];
  const activeTab = focusedPane?.tabs.find((t) => t.id === focusedPane.activeTabId);

  const activeTabCwd = useTabMetadataStore(
    (state) => (activeTab?.id ? state.metadata[activeTab.id]?.cwd : undefined),
  );
  const gitPhase = useGitStatusStore((state) => state.phase);
  const gitStatus = useGitStatusStore((state) => state.status);
  const gitBranch = useGitStatusStore((state) => state.branch);
  const resetGitStatusForTarget = useGitStatusStore((state) => state.resetForTarget);
  const fetchGitStatusForTarget = useGitStatusStore((state) => state.fetchForTarget);

  const gitCwdKey = activeTabCwd || activeTab?.cwd || activeTab?.sessionName || null;
  const gitTmuxSession = activeTab?.sessionName ?? null;
  const gitShortcut = `${mod}⇧F`;
  const gitIndicators = getGitStatusIndicators(gitStatus);
  const gitTooltipLabel = `${formatGitStatusSummary(gitPhase, gitBranch, gitStatus, 'Git panel')} (${gitShortcut})`;
  const hasGitInlineStatus = gitIndicators.length > 0 || gitPhase === 'error';

  useEffect(() => {
    const target = { cwdKey: gitCwdKey, tmuxSession: gitTmuxSession };
    resetGitStatusForTarget(target);
    void fetchGitStatusForTarget(target);

    if (!gitCwdKey || !gitTmuxSession) return undefined;

    const timer = window.setInterval(() => {
      void fetchGitStatusForTarget(target);
    }, GIT_STATUS_REFRESH_MS);
    return () => window.clearInterval(timer);
  }, [fetchGitStatusForTarget, gitCwdKey, gitTmuxSession, resetGitStatusForTarget]);

  const editorUrl = useConfigStore((state) => state.editorUrl);
  const editorPreset = useConfigStore((state) => state.editorPreset);
  const isRemote = useIsRemoteModeStable();

  const editorTarget = useMemo(
    () => buildEditorUrl(editorPreset, editorUrl, activeTabCwd || activeTab?.cwd || '/'),
    [editorPreset, editorUrl, activeTabCwd, activeTab?.cwd],
  );
  const editorTargetIsSafe = !!editorTarget && isSafeEditorTarget(editorTarget);
  const remoteNotSupported = !!editorTarget && editorTargetIsSafe && typeof window !== 'undefined'
    && !canOpenEditorTarget(editorPreset, editorTarget, window.location.hostname);
  const editorTooltipLabel = remoteNotSupported ? t('editorRemoteNotSupported') : t('openEditor');
  const paneId = focusedPane?.id;

  return (
    <div
      ref={ref}
      className={cn(
        'relative z-40 flex shrink-0 items-center bg-background',
        inline ? 'gap-1 border-l border-border px-1' : 'h-12 border-b border-border px-3',
      )}
      onClick={inline ? (event) => event.stopPropagation() : undefined}
      {...(isElectron ? { style: { WebkitAppRegion: 'drag' } as React.CSSProperties } : {})}
    >
      <div className="mr-auto flex shrink-0 items-center gap-2" {...(isElectron ? { style: { WebkitAppRegion: 'no-drag' } as React.CSSProperties } : {})}>
        <SystemResources />
        <RemoteNodeBadge showBackButton={!inline} />
      </div>
      <TooltipProvider>
        <div
          className="flex shrink-0 items-center gap-1"
          {...(isElectron ? { style: { WebkitAppRegion: 'no-drag' } as React.CSSProperties } : {})}
        >
          {editorPreset !== 'off' && !isRemote && (
          <Tooltip>
            <TooltipTrigger
              className={cn(
                'flex h-7 w-7 items-center justify-center text-muted-foreground',
                remoteNotSupported
                  ? 'cursor-not-allowed opacity-30'
                  : 'hover:text-foreground',
              )}
              aria-disabled={remoteNotSupported || undefined}
              onClick={() => {
                if (remoteNotSupported) return;
                if (!editorTarget) {
                  toast.info(t('editorUrlNotSet'));
                  return;
                }
                if (!editorTargetIsSafe) {
                  toast.error(t('editorUrlNotSet'));
                  return;
                }
                openEditorTarget(editorTarget);
              }}
              aria-label={t('openEditor')}
            >
              {editorTarget
                ? <EditorIcon preset={editorPreset} className="h-3.5 w-3.5" />
                : <FolderCode className="h-3.5 w-3.5" />}
            </TooltipTrigger>
            <TooltipContent side="bottom">{editorTooltipLabel}</TooltipContent>
          </Tooltip>
          )}

          {editorPreset !== 'off' && !isRemote && <div className="h-5 w-px bg-border" />}

          <div className="relative">
            <Tooltip>
              <TooltipTrigger
                className={cn(
                  'flex h-7 w-7 items-center justify-center text-muted-foreground',
                  canSplit
                    ? 'hover:text-foreground'
                    : 'cursor-not-allowed opacity-30',
                )}
                onClick={canSplit && paneId ? () => onSplitPane(paneId, 'horizontal') : undefined}
                disabled={!canSplit}
                aria-label={t('splitVertical')}
              >
                {isSplitting ? (
                  <Spinner className="h-3 w-3" />
                ) : (
                  <SplitVerticalIcon className="h-3.5 w-3.5" />
                )}
              </TooltipTrigger>
              <TooltipContent side="bottom">{splitRightDisplay
                ? t('splitVerticalShortcut', { shortcut: isMac ? splitRightDisplay.mac : splitRightDisplay.other })
                : t('splitVertical')}</TooltipContent>
            </Tooltip>
            {splitRightDisplay && (
              <ShortcutKey
                {...splitRightDisplay}
                className={cn(
                  'absolute -right-0.5 -top-1.5 rounded bg-muted px-1 py-0.5 text-[10px] font-medium leading-none text-muted-foreground transition-opacity duration-200 pointer-events-none',
                  showShortcuts ? 'opacity-100' : 'opacity-0',
                )}
              />
            )}
          </div>

          <div className="relative">
            <Tooltip>
              <TooltipTrigger
                className={cn(
                  'flex h-7 w-7 items-center justify-center text-muted-foreground',
                  canSplit
                    ? 'hover:text-foreground'
                    : 'cursor-not-allowed opacity-30',
                )}
                onClick={canSplit && paneId ? () => onSplitPane(paneId, 'vertical') : undefined}
                disabled={!canSplit}
                aria-label={t('splitHorizontal')}
              >
                {isSplitting ? (
                  <Spinner className="h-3 w-3" />
                ) : (
                  <SplitHorizontalIcon className="h-3.5 w-3.5" />
                )}
              </TooltipTrigger>
              <TooltipContent side="bottom">{splitDownDisplay
                ? t('splitHorizontalShortcut', { shortcut: isMac ? splitDownDisplay.mac : splitDownDisplay.other })
                : t('splitHorizontal')}</TooltipContent>
            </Tooltip>
            {splitDownDisplay && (
              <ShortcutKey
                {...splitDownDisplay}
                className={cn(
                  'absolute -right-0.5 -top-1.5 rounded bg-muted px-1 py-0.5 text-[10px] font-medium leading-none text-muted-foreground transition-opacity duration-200 pointer-events-none',
                  showShortcuts ? 'opacity-100' : 'opacity-0',
                )}
              />
            )}
          </div>

          {paneCount >= 2 && (
            <div className="relative">
              <Tooltip>
                <TooltipTrigger
                  className="flex h-7 w-7 items-center justify-center text-muted-foreground hover:text-foreground"
                  onClick={onEqualizeRatios}
                  aria-label={t('equalSplit')}
                >
                  <EqualizeIcon className="h-3.5 w-3.5" />
                </TooltipTrigger>
                <TooltipContent side="bottom">{t('equalSplit')}</TooltipContent>
              </Tooltip>
              <ShortcutKey
                mac="⌘⌥="
                other="^⌥="
                className={cn(
                  'absolute -right-0.5 -top-1.5 rounded bg-muted px-1 py-0.5 text-[10px] font-medium leading-none text-muted-foreground transition-opacity duration-200 pointer-events-none',
                  showShortcuts ? 'opacity-100' : 'opacity-0',
                )}
              />
            </div>
          )}

          <div className="mx-1 h-5 w-px bg-border" />

          <div className="relative">
            <Tooltip>
              <TooltipTrigger
                className={cn(
                  'flex h-7 min-w-7 items-center justify-center rounded text-muted-foreground transition-colors',
                  hasGitInlineStatus && 'gap-1 px-1.5',
                  isGitPanelOpen
                    ? 'bg-accent text-foreground'
                    : 'hover:bg-accent hover:text-foreground',
                )}
                onClick={onToggleGitPanel}
                aria-pressed={isGitPanelOpen}
                aria-label="Toggle Git panel"
              >
                <GitCompareArrows className="h-3.5 w-3.5" />
                {gitPhase === 'error' && (
                  <span className="text-[10px] font-semibold leading-none text-negative/70" aria-hidden="true">!</span>
                )}
                {gitIndicators.map((indicator) => (
                  <span
                    key={indicator.key}
                    className={cn(
                      'flex h-4 min-w-0 items-center justify-center text-[10px] font-medium leading-none',
                      gitIndicatorToneClass[indicator.tone],
                    )}
                    aria-hidden="true"
                  >
                    {indicator.label}
                  </span>
                ))}
              </TooltipTrigger>
              <TooltipContent side="bottom">{gitTooltipLabel}</TooltipContent>
            </Tooltip>
            <ShortcutKey
              mac="⌘⇧F"
              other="^⇧F"
              className={cn(
                'absolute -right-0.5 -top-1.5 rounded bg-muted px-1 py-0.5 text-[10px] font-medium leading-none text-muted-foreground transition-opacity duration-200 pointer-events-none',
                showShortcuts && !isGitPanelOpen ? 'opacity-100' : 'opacity-0',
              )}
            />
          </div>
          <NotificationCenter />
        </div>
      </TooltipProvider>
    </div>
  );
};

export default ContentHeader;
