import Head from 'next/head';
import dynamic from 'next/dynamic';
import type { GetServerSideProps } from 'next';
import { SWRConfig } from 'swr';
import os from 'os';
import { getWorkspaces, createWorkspace } from '@/lib/workspace-store';
import { getConfig } from '@/lib/config-store';
import { readQuickPrompts } from '@/lib/quick-prompts-store';
import type { IQuickPromptsData } from '@/lib/quick-prompts-store';
import { readSidebarItems } from '@/lib/sidebar-items-store';
import type { ISidebarItemsData } from '@/lib/sidebar-items-store';
import type { IWorkspaceInitialData } from '@/hooks/use-workspace-store';
import type { IConfigInitialData } from '@/hooks/use-config-store';
import { initTerminalTheme } from '@/hooks/use-terminal-theme';
import { useEffect, useRef } from 'react';
import { useTheme } from 'next-themes';
import useIsMobile from '@/hooks/use-is-mobile';
import useBrowserTitle from '@/hooks/use-browser-title';
import { getPageShellLayout } from '@/components/layout/page-shell';
import { requireAuth } from '@/lib/require-auth';
import { loadMessagesServer } from '@/lib/load-messages';
import WorkspacePageLoading from '@/components/features/workspace/workspace-page-loading';
import { buildNodeCookie } from '@/lib/remote-node-cookie';
import { lookupRemoteNode } from '@/lib/remote-nodes';
import { buildRemotePageData } from '@/lib/remote-node-page';
import {
  NODE_COOKIE,
  isValidNodeId,
  toPublicNode,
  type INodeError,
  type IRemoteNodePublic,
} from '@/lib/remote-node-protocol';
import RemoteNodeOffline from '@/components/features/remote-nodes/remote-node-offline';
import useRemoteNodeStore from '@/hooks/use-remote-node-store';

const TerminalPage = dynamic(
  () => import('@/components/features/workspace/terminal-page'),
  { ssr: false, loading: WorkspacePageLoading },
);

const MobileTerminalPage = dynamic(
  () => import('@/components/features/mobile/mobile-terminal-page'),
  { ssr: false, loading: WorkspacePageLoading },
);

interface IIndexProps extends Record<string, unknown> {
  initialWorkspace: IWorkspaceInitialData;
  initialConfig: IConfigInitialData;
  initialQuickPrompts: IQuickPromptsData;
  initialSidebarItems: ISidebarItemsData;
  remoteNode: IRemoteNodePublic | null;
  remoteError: INodeError | null;
  messages: Record<string, Record<string, unknown>>;
}

const Index = ({ initialConfig, initialQuickPrompts, initialSidebarItems, remoteNode, remoteError }: IIndexProps) => {
  const isMobile = useIsMobile();
  const { setTheme } = useTheme();
  useBrowserTitle('purplemux-improved');
  const themeInitRef = useRef(false);
  const setActiveNode = useRemoteNodeStore((s) => s.setActiveNode);
  useEffect(() => {
    setActiveNode(remoteNode?.id ?? null, remoteNode ?? null);
  }, [remoteNode, setActiveNode]);
  useEffect(() => {
    if (!themeInitRef.current) {
      themeInitRef.current = true;
      if (initialConfig.appTheme) {
        setTheme(initialConfig.appTheme);
      }
      if (initialConfig.terminalTheme) {
        initTerminalTheme(initialConfig.terminalTheme);
      }
    }
  }, [initialConfig, setTheme]);

  return (
    <SWRConfig value={{ fallback: { '/api/quick-prompts': initialQuickPrompts, '/api/sidebar-items': initialSidebarItems } }}>
      <Head>
        <title>purplemux-improved</title>
      </Head>
      {remoteError ? (
        <RemoteNodeOffline nodeName={remoteNode?.name ?? ''} error={remoteError} />
      ) : isMobile ? (
        <MobileTerminalPage />
      ) : (
        <TerminalPage />
      )}
    </SWRConfig>
  );
};

Index.getLayout = getPageShellLayout;

export const getServerSideProps: GetServerSideProps<IIndexProps> = async (context) => {
  const nodeId = context.req.cookies[NODE_COOKIE];
  const lookup = nodeId && isValidNodeId(nodeId) ? await lookupRemoteNode(nodeId) : null;

  return requireAuth<IIndexProps>(context, async () => {
    const node = lookup?.node ?? null;

    if (node) {
      const remote = await buildRemotePageData(node);
      const props: IIndexProps = {
        initialWorkspace: remote.initialWorkspace,
        initialConfig: remote.initialConfig,
        initialQuickPrompts: remote.initialQuickPrompts,
        initialSidebarItems: remote.initialSidebarItems,
        remoteNode: toPublicNode(node),
        remoteError: remote.remoteError,
        messages: remote.messages,
      };
      return { props };
    }

    if (nodeId && (!lookup || lookup.readable)) {
      context.res.setHeader('Set-Cookie', buildNodeCookie(null, context.req.headers['x-forwarded-proto'] === 'https'));
    }

    const [data, configData, quickPrompts, sidebarItems, messages] = await Promise.all([getWorkspaces(), getConfig(), readQuickPrompts(), readSidebarItems(), loadMessagesServer()]);

    if (data.workspaces.length === 0) {
      const ws = await createWorkspace(os.homedir());
      data.workspaces.push(ws);
    }

    const { authPassword, authSecret: _, ...safeConfig } = configData;
    const hostEnvLocked = typeof process.env.HOST === 'string' && process.env.HOST.trim().length > 0;
    const { isBoundToLocalhostOnly } = await import('@/lib/access-filter');
    const bindHostIsLocal = isBoundToLocalhostOnly();
    const props: IIndexProps = {
      initialWorkspace: data,
      initialConfig: { ...safeConfig, hasAuthPassword: !!authPassword, hostEnvLocked, bindHostIsLocal },
      initialQuickPrompts: quickPrompts,
      initialSidebarItems: sidebarItems,
      remoteNode: null,
      remoteError: null,
      messages,
    };
    return { props };
  }, { skipPreflight: Boolean(lookup?.node) });
};

export default Index;
