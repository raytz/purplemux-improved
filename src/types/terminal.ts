import type { TCliState } from '@/types/timeline';

export type TConnectionStatus =
  | 'connecting'
  | 'connected'
  | 'reconnecting'
  | 'disconnected'
  | 'session-ended';

export type TDisconnectReason =
  | 'max-connections'
  | 'pty-error'
  | 'session-not-found'
  | 'reconnect-exhausted'
  | 'node-unreachable'
  | 'node-auth-failed'
  | 'node-access-denied'
  | 'node-timeout'
  | 'node-bad-response'
  | 'node-backpressure'
  | 'node-error'
  | null;

export type TPanelType = 'terminal' | 'claude-code' | 'codex-cli' | 'agent-sessions' | 'web-browser' | 'diff';
export type TDiffViewMode = 'split' | 'unified';
export type TDiffTab = 'changes' | 'history';

export interface IDiffSettings {
  activeTab?: TDiffTab;
  viewMode?: TDiffViewMode;
  panelOpen?: boolean;
  panelSize?: number;
}

export interface IAgentState {
  providerId: string;
  sessionId: string | null;
  jsonlPath: string | null;
  summary: string | null;
}

export interface ITab {
  id: string;
  sessionName: string;
  name: string;
  order: number;
  title?: string;
  cwd?: string;
  panelType?: TPanelType;
  agentState?: IAgentState;
  /** @deprecated use agentState; kept for disk back-compat */
  claudeSessionId?: string | null;
  /** @deprecated use agentState; kept for disk back-compat */
  claudeJsonlPath?: string | null;
  /** @deprecated use agentState; kept for disk back-compat */
  claudeSummary?: string | null;
  lastUserMessage?: string | null;
  lastCommand?: string | null;
  cliState?: TCliState;
  dismissedAt?: number | null;
  webUrl?: string | null;
  terminalRatio?: number;
  terminalCollapsed?: boolean;
}

export interface ISplitNode {
  type: 'split';
  orientation: 'horizontal' | 'vertical';
  ratio: number;
  children: [TLayoutNode, TLayoutNode];
}

export interface IPaneNode {
  type: 'pane';
  id: string;
  tabs: ITab[];
  activeTabId: string | null;
}

export type TLayoutNode = ISplitNode | IPaneNode;

export interface ILayoutData {
  root: TLayoutNode;
  activePaneId: string | null;
  diffSettings?: IDiffSettings;
  updatedAt: string;
}

export interface IWorkspace {
  agentProcessTransfers?: import('@/types/agent-process').IAgentProcessTransfer[];
  id: string;
  name: string;
  directories: string[];
  groupId?: string | null;
  parentWorkspaceId?: string;
  lastOpenedAt?: string;
  worktree?: { repository: string; branch: string; baseCommit: string };
}

export interface IWorkspaceGroup {
  id: string;
  name: string;
  collapsed?: boolean;
}

export interface IWorkspacesData {
  skippedAppVersions?: Partial<Record<import('@/types/app-update').TAppUpdateTarget, string>>;
  idleTabPolicy?: import('@/lib/idle-tab-policy').TIdleTabPolicy;
  scheduledTasks?: import('@/lib/scheduled-tasks').IScheduledTask[];
  terminalCommands?: import('@/lib/terminal-custom-commands').ITerminalCommand[];
  terminalKeys?: import('@/lib/terminal-keys').ITerminalKeySetting[];
  sessionWorkflow?: import('@/lib/session-workflow').ISessionWorkflow;
  workspaces: IWorkspace[];
  groups?: IWorkspaceGroup[];
  activeWorkspaceId?: string;
  sidebarCollapsed: boolean;
  sidebarWidth: number;
  updatedAt: string;
}
