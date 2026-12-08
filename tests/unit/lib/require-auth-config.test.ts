import type { GetServerSidePropsContext } from 'next';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { requireAuth } from '@/lib/require-auth';
import { getServerSideProps as statsProps } from '@/pages/stats';
import { getServerSideProps as reportsProps } from '@/pages/reports';
import { getServerSideProps as webviewProps } from '@/pages/webview';

const mocks = vi.hoisted(() => ({
  verify: vi.fn(),
  preflight: vi.fn(),
  getConfig: vi.fn(),
  lookupRemoteNode: vi.fn(),
  buildRemoteSecondaryConfig: vi.fn(),
}));
vi.mock('@/lib/auth', () => ({ SESSION_COOKIE: 'session', verifySessionToken: mocks.verify }));
vi.mock('@/lib/preflight', () => ({ getCachedPreflightStatus: mocks.preflight }));
vi.mock('@/lib/config-store', () => ({ getConfig: mocks.getConfig }));
vi.mock('@/lib/access-filter', () => ({ isBoundToLocalhostOnly: () => true }));
vi.mock('@/lib/load-messages', () => ({ loadMessagesServer: async () => ({ header: {} }) }));
vi.mock('@/lib/remote-nodes', () => ({ lookupRemoteNode: mocks.lookupRemoteNode }));
vi.mock('@/lib/remote-node-page', () => ({ buildRemoteSecondaryConfig: mocks.buildRemoteSecondaryConfig }));
vi.mock('@/components/layout/page-shell', () => ({ getPageShellWithTitlebarLayout: vi.fn() }));

const context = (url = '/stats', cookies: Record<string, string> = { session: 'valid' }, setHeader = vi.fn()) =>
  ({ req: { cookies, headers: {} }, res: { setHeader }, resolvedUrl: url }) as unknown as GetServerSidePropsContext;
const saved = { updatedAt: '2026-10-21T00:00:00Z', systemResourcesEnabled: false, locale: 'zh-CN', authSecret: 'secret', authPassword: 'hash' };
beforeEach(() => {
  vi.clearAllMocks();
  mocks.verify.mockResolvedValue({});
  mocks.preflight.mockResolvedValue({ tmux: { installed: true, compatible: true }, git: { installed: true } });
  mocks.getConfig.mockResolvedValue(saved);
  mocks.lookupRemoteNode.mockResolvedValue({ node: null });
});

describe('authenticated page configuration', () => {
  it.each([['/stats', statsProps], ['/reports', reportsProps], ['/webview', webviewProps]] as const)(
    'supplies the saved monitor setting and excludes secrets on direct %s loads', async (url, getProps) => {
      const result = await getProps(context(url));
      expect(result).toMatchObject({ props: { initialConfig: {
        systemResourcesEnabled: false, locale: 'zh-CN', hasAuthPassword: true,
        hostEnvLocked: typeof process.env.HOST === 'string' && process.env.HOST.trim().length > 0,
        bindHostIsLocal: true,
      } } });
      expect(JSON.stringify(result)).not.toContain('authSecret');
      expect(JSON.stringify(result)).not.toContain('"authPassword"');
      expect(mocks.getConfig).toHaveBeenCalledTimes(1);
    },
  );
  it('preserves the existing home snapshot including derived host flags', async () => {
    const initialConfig = { systemResourcesEnabled: false, hostEnvLocked: true, bindHostIsLocal: true };
    const result = await requireAuth(context('/'), async () => ({ props: { initialConfig } }));
    expect(result).toMatchObject({ props: { initialConfig } });
    expect(mocks.getConfig).not.toHaveBeenCalled();
  });
  it('does not read configuration for unauthenticated visitors', async () => {
    mocks.verify.mockResolvedValue(null);
    const handler = vi.fn();
    expect(await requireAuth(context(), handler)).toEqual({ redirect: { destination: '/login', permanent: false } });
    expect(handler).not.toHaveBeenCalled();
    expect(mocks.getConfig).not.toHaveBeenCalled();
  });
  it('keeps failed preflight redirects ahead of configuration reads', async () => {
    mocks.preflight.mockResolvedValue({ tmux: { installed: false, compatible: false }, git: { installed: true } });
    expect(await requireAuth(context())).toMatchObject({ redirect: { destination: '/tools-required?from=%2Fstats' } });
    expect(mocks.getConfig).not.toHaveBeenCalled();
  });
  it.each([{ redirect: { destination: '/', permanent: false } }, { notFound: true as const }])('does not add configuration to non-page results: %j', async (result) => {
    expect(await requireAuth(context(), async () => result)).toBe(result);
    expect(mocks.getConfig).not.toHaveBeenCalled();
  });
  it('projects the active node config on secondary pages', async () => {
    mocks.lookupRemoteNode.mockResolvedValue({
      node: { id: 'node_abcdefgh1234', name: 'Home', baseUrl: 'http://10.0.0.2:8022', token: 'tok', createdAt: '', updatedAt: '' },
    });
    mocks.buildRemoteSecondaryConfig.mockResolvedValue({ locale: 'en', appTheme: 'remote-theme' });

    const result = await requireAuth(context('/stats', { session: 'valid', 'pmux-node': 'node_abcdefgh1234' }));

    expect(mocks.buildRemoteSecondaryConfig).toHaveBeenCalled();
    expect(result).toMatchObject({ props: { initialConfig: { appTheme: 'remote-theme', locale: 'en' }, activeRemoteNodeId: 'node_abcdefgh1234' } });
    expect(mocks.getConfig).not.toHaveBeenCalled();
  });
  it('uses the local config and clears the stale cookie when the node cookie points at an unknown node', async () => {
    mocks.lookupRemoteNode.mockResolvedValue({ node: null, readable: true });
    const setHeader = vi.fn();
    const result = await requireAuth(context('/stats', { session: 'valid', 'pmux-node': 'node_missing00000' }, setHeader));

    expect(mocks.buildRemoteSecondaryConfig).not.toHaveBeenCalled();
    expect(result).toMatchObject({ props: { initialConfig: { locale: 'zh-CN', systemResourcesEnabled: false } } });
    expect(setHeader).toHaveBeenCalledWith('Set-Cookie', expect.stringContaining('pmux-node=;'));
  });
  it('preserves the node cookie on secondary pages when the registry is temporarily unreadable', async () => {
    mocks.lookupRemoteNode.mockResolvedValue({ node: null, readable: false });
    const setHeader = vi.fn();
    await requireAuth(context('/stats', { session: 'valid', 'pmux-node': 'node_abcdefgh1234' }, setHeader));

    expect(setHeader).not.toHaveBeenCalled();
  });
});
