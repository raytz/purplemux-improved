import { fetchPeerInitialData, RemoteNodeClientError } from '@/lib/remote-node-client';
import { getConfig } from '@/lib/config-store';
import { toPublicConfig } from '@/lib/public-config';
import { loadMessagesServer } from '@/lib/load-messages';
import { nodeError, projectRemoteConfig, type INodeError, type IRemoteNode } from '@/lib/remote-node-protocol';
import type { IWorkspaceInitialData } from '@/hooks/use-workspace-store';
import type { IConfigInitialData } from '@/hooks/use-config-store';
import type { IQuickPromptsData } from '@/lib/quick-prompts-store';
import type { ISidebarItemsData } from '@/lib/sidebar-items-store';

export interface IRemotePageData {
  initialWorkspace: IWorkspaceInitialData;
  initialConfig: IConfigInitialData;
  initialQuickPrompts: IQuickPromptsData;
  initialSidebarItems: ISidebarItemsData;
  messages: Record<string, Record<string, unknown>>;
  remoteError: INodeError | null;
}

const EMPTY_WORKSPACE: IWorkspaceInitialData = {
  workspaces: [],
  groups: [],
  activeWorkspaceId: null,
  sidebarCollapsed: false,
  sidebarWidth: 220,
};

const EMPTY_QUICK_PROMPTS: IQuickPromptsData = {
  builtins: [],
  custom: [],
  order: [],
};

const EMPTY_SIDEBAR_ITEMS: ISidebarItemsData = {
  builtins: [],
  custom: [],
  order: [],
};

const toRemoteError = (error: unknown): INodeError => {
  if (error instanceof RemoteNodeClientError) return error.toError();
  return nodeError('NODE_UNREACHABLE', 'Remote node is unreachable');
};

const pickAppearance = (config: IConfigInitialData): IConfigInitialData =>
  projectRemoteConfig(config) as IConfigInitialData;

const getLocalInitialConfig = async (): Promise<IConfigInitialData> => {
  const [config, { isBoundToLocalhostOnly }] = await Promise.all([
    getConfig().catch(() => null),
    import('@/lib/access-filter'),
  ]);
  const hostEnvLocked = typeof process.env.HOST === 'string' && process.env.HOST.trim().length > 0;
  const bindHostIsLocal = isBoundToLocalhostOnly();
  if (!config) return { locale: undefined, hasAuthPassword: true, hostEnvLocked, bindHostIsLocal };
  return {
    ...toPublicConfig(config),
    hasAuthPassword: Boolean(config.authPassword),
    hostEnvLocked,
    bindHostIsLocal,
  };
};

export const buildRemotePageData = async (node: IRemoteNode): Promise<IRemotePageData> => {
  const localConfig = await getLocalInitialConfig();
  const localLocale = localConfig.locale;
  try {
    const [peer, messages] = await Promise.all([
      fetchPeerInitialData(node),
      loadMessagesServer(localLocale),
    ]);
    return {
      initialWorkspace: peer.workspace,
      // A local config is the base; only the remote node's appearance fields may override it.
      initialConfig: { ...localConfig, ...pickAppearance(peer.config), locale: localLocale },
      initialQuickPrompts: peer.quickPrompts,
      initialSidebarItems: peer.sidebarItems,
      messages,
      remoteError: null,
    };
  } catch (error) {
    const remoteError = toRemoteError(error);
    const messages = await loadMessagesServer(localLocale);
    return {
      initialWorkspace: EMPTY_WORKSPACE,
      initialConfig: localConfig,
      initialQuickPrompts: EMPTY_QUICK_PROMPTS,
      initialSidebarItems: EMPTY_SIDEBAR_ITEMS,
      messages,
      remoteError,
    };
  }
};
