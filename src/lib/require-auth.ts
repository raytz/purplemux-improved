import type { GetServerSidePropsContext, GetServerSidePropsResult } from 'next';
import { verifySessionToken, SESSION_COOKIE } from '@/lib/auth';
import { getCachedPreflightStatus } from '@/lib/preflight';
import { getConfig } from '@/lib/config-store';
import { toPublicConfig } from '@/lib/public-config';
import { NODE_COOKIE, isValidNodeId, type IRemoteNode } from '@/lib/remote-node-protocol';
import { buildNodeCookie } from '@/lib/remote-node-cookie';

interface IRequireAuthOptions {
  skipPreflight?: boolean;
}

const lookupActiveNode = async (context: GetServerSidePropsContext): Promise<IRemoteNode | null> => {
  const nodeId = context.req.cookies[NODE_COOKIE];
  if (!nodeId) return null;
  if (!isValidNodeId(nodeId)) {
    context.res?.setHeader('Set-Cookie', buildNodeCookie(null, context.req.headers['x-forwarded-proto'] === 'https'));
    return null;
  }
  const { lookupRemoteNode } = await import('@/lib/remote-nodes');
  const { node, readable } = await lookupRemoteNode(nodeId);
  if (!node && readable) {
    context.res?.setHeader('Set-Cookie', buildNodeCookie(null, context.req.headers['x-forwarded-proto'] === 'https'));
  }
  return node;
};

export const requireAuth = async <T extends Record<string, unknown>>(
  context: GetServerSidePropsContext,
  handler?: () => Promise<GetServerSidePropsResult<T>>,
  options?: IRequireAuthOptions,
): Promise<GetServerSidePropsResult<T>> => {
  const token = context.req.cookies[SESSION_COOKIE];
  if (!token || !(await verifySessionToken(token))) {
    return { redirect: { destination: '/login', permanent: false } };
  }

  const activeNode = await lookupActiveNode(context);

  // The agent and the tmux sessions live on the remote node, so A's local
  // runtime check must not send the user to /tools-required.
  if (!options?.skipPreflight && !activeNode) {
    const runtime = await getCachedPreflightStatus();
    if (!(runtime.tmux.installed && runtime.tmux.compatible && runtime.git.installed)) {
      const from = context.resolvedUrl || '/';
      return { redirect: { destination: `/tools-required?from=${encodeURIComponent(from)}`, permanent: false } };
    }
  }

  const result = handler ? await handler() : ({ props: {} } as GetServerSidePropsResult<T>);

  if ('props' in result && result.props && !(result.props instanceof Promise)) {
    const props = result.props as Record<string, unknown>;
    props.isElectron = /Electron/i.test(context.req.headers['user-agent'] ?? '');
    if (!('remoteNode' in props)) props.activeRemoteNodeId = activeNode?.id ?? null;
    if (!props.initialConfig) {
      // Secondary pages must hydrate the node's appearance in remote mode too,
      // not A's local appearance (spec §5).
      if (activeNode) {
        const { buildRemoteSecondaryConfig } = await import('@/lib/remote-node-page');
        props.initialConfig = await buildRemoteSecondaryConfig(activeNode);
      } else {
        const { isBoundToLocalhostOnly } = await import('@/lib/access-filter');
        props.initialConfig = {
          ...toPublicConfig(await getConfig()),
          hostEnvLocked: typeof process.env.HOST === 'string' && process.env.HOST.trim().length > 0,
          bindHostIsLocal: isBoundToLocalhostOnly(),
        };
      }
    }
  }

  return result;
};
