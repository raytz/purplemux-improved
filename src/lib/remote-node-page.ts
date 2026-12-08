import { fetchPeerConfig, fetchPeerInitialData, RemoteNodeClientError } from '@/lib/remote-node-client';
import { getConfig } from '@/lib/config-store';
import { toPublicConfig } from '@/lib/public-config';
import { loadMessagesServer } from '@/lib/load-messages';
import { createLogger } from '@/lib/logger';
import {
  markRemoteConfig,
  nodeError,
  projectRemoteConfig,
  stripRemoteConfigFields,
  type INodeError,
  type IRemoteNode,
} from '@/lib/remote-node-protocol';
import type { IWorkspaceInitialData } from '@/hooks/use-workspace-store';
import type { IConfigInitialData } from '@/hooks/use-config-store';
import type { IQuickPromptsData } from '@/lib/quick-prompts-store';
import type { ISidebarItemsData } from '@/lib/sidebar-items-store';

const log = createLogger('remote-node-page');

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
  // Marked so the client treats it as remote even before the active-node store
  // hydrates; otherwise the local timestamp guard seeds on the node's clock.
  markRemoteConfig(projectRemoteConfig(config)) as IConfigInitialData;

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

const mergeRemoteInitialConfig = (
  localConfig: IConfigInitialData,
  peerConfig: IConfigInitialData,
): IConfigInitialData => ({
  // Strip local appearance fields and A's updatedAt so unset remote appearance
  // keys fall back to defaults instead of bleeding A's theme/CSS or seeding the
  // remote timestamp guard with A's clock. `localBase: true` tells hydrate() to
  // apply A's local fields (locale, notifications, auth status, etc.) from this
  // SSR snapshot while still tracking the remote clock independently.
  ...stripRemoteConfigFields(localConfig as Record<string, unknown>),
  ...pickAppearance(peerConfig),
  locale: localConfig.locale,
  localBase: true,
});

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
      initialConfig: mergeRemoteInitialConfig(localConfig, peer.config),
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

// Secondary SSR pages only need the config hydration that `/` gets from
// buildRemotePageData; their own handlers supply the workspace data. The fetch
// stays short: an offline node must not stall every page navigation.
const SECONDARY_CONFIG_TIMEOUT_MS = 1500;

export const buildRemoteSecondaryConfig = async (node: IRemoteNode): Promise<IConfigInitialData> => {
  const localConfig = await getLocalInitialConfig();
  try {
    const peerConfig = await fetchPeerConfig(node, { timeoutMs: SECONDARY_CONFIG_TIMEOUT_MS });
    return mergeRemoteInitialConfig(localConfig, peerConfig);
  } catch (error) {
    log.warn(`remote config fetch failed for node ${node.id}: ${error instanceof Error ? error.message : String(error)}`);
    return localConfig;
  }
};
