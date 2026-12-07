import type { GetServerSidePropsContext, GetServerSidePropsResult } from 'next';
import { verifySessionToken, SESSION_COOKIE } from '@/lib/auth';
import { getCachedPreflightStatus } from '@/lib/preflight';
import { getConfig } from '@/lib/config-store';
import { toPublicConfig } from '@/lib/public-config';
import { NODE_COOKIE } from '@/lib/remote-node-protocol';

interface IRequireAuthOptions {
  skipPreflight?: boolean;
}

// The agent and the tmux sessions live on the remote node, so A's local runtime
// check must not send the user to /tools-required.
const hasActiveRemoteNode = async (context: GetServerSidePropsContext): Promise<boolean> => {
  const nodeId = context.req.cookies[NODE_COOKIE];
  if (!nodeId) return false;
  const { lookupRemoteNode } = await import('@/lib/remote-nodes');
  const { node } = await lookupRemoteNode(nodeId);
  return node !== null;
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

  if (!options?.skipPreflight && !(await hasActiveRemoteNode(context))) {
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
    if (!props.initialConfig) {
      const { isBoundToLocalhostOnly } = await import('@/lib/access-filter');
      props.initialConfig = {
        ...toPublicConfig(await getConfig()),
        hostEnvLocked: typeof process.env.HOST === 'string' && process.env.HOST.trim().length > 0,
        bindHostIsLocal: isBoundToLocalhostOnly(),
      };
    }
  }

  return result;
};
