import { fetchPeerInitialData, RemoteNodeClientError } from '@/lib/remote-node-client';
import { getConfig } from '@/lib/config-store';
import { loadMessagesServer } from '@/lib/load-messages';
import { nodeError, type INodeError, type IRemoteNode } from '@/lib/remote-node-protocol';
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

export const buildRemotePageData = async (node: IRemoteNode): Promise<IRemotePageData> => {
  const localLocale = await getConfig().then((config) => config.locale).catch(() => undefined);
  try {
    const [peer, messages] = await Promise.all([
      fetchPeerInitialData(node),
      loadMessagesServer(localLocale),
    ]);
    return {
      initialWorkspace: peer.workspace,
      // The UI language follows the hosting instance; only the remote node's data is proxied.
      initialConfig: { ...peer.config, locale: localLocale },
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
      // The remote auth state is unknown while offline; never render a passwordless state.
      initialConfig: { locale: localLocale, hasAuthPassword: true },
      initialQuickPrompts: EMPTY_QUICK_PROMPTS,
      initialSidebarItems: EMPTY_SIDEBAR_ITEMS,
      messages,
      remoteError,
    };
  }
};
