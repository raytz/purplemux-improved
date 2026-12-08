import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  fetchPeerInitialData: vi.fn(),
  fetchPeerConfig: vi.fn(),
  getConfig: vi.fn(),
  loadMessagesServer: vi.fn(),
}));

vi.mock('@/lib/remote-node-client', async () => {
  const actual = await vi.importActual<typeof import('@/lib/remote-node-client')>('@/lib/remote-node-client');
  return { ...actual, fetchPeerInitialData: mocks.fetchPeerInitialData, fetchPeerConfig: mocks.fetchPeerConfig };
});
vi.mock('@/lib/config-store', () => ({ getConfig: mocks.getConfig }));
vi.mock('@/lib/load-messages', () => ({ loadMessagesServer: mocks.loadMessagesServer }));

import { RemoteNodeClientError } from '@/lib/remote-node-client';
import { buildRemotePageData, buildRemoteSecondaryConfig } from '@/lib/remote-node-page';
import type { IRemoteNode } from '@/lib/remote-node-protocol';
import useConfigStore, { resetConfigHydrationBaselines } from '@/hooks/use-config-store';

const node: IRemoteNode = {
  id: 'node_abcdefgh1234',
  name: 'Home',
  baseUrl: 'http://10.0.0.2:8022',
  token: 'tok',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};

const peer = {
  workspace: { workspaces: [{ id: 'ws_remote', name: 'Remote' }], groups: [], activeWorkspaceId: 'ws_remote', sidebarCollapsed: false, sidebarWidth: 220 },
  config: { appTheme: 'dark', locale: 'ko', hasAuthPassword: true },
  quickPrompts: { builtins: [], custom: [], order: [] },
  sidebarItems: { builtins: [], custom: [], order: [] },
};

beforeEach(() => {
  vi.resetAllMocks();
  mocks.getConfig.mockResolvedValue({ locale: 'en' });
  mocks.loadMessagesServer.mockResolvedValue({ common: {} });
  mocks.fetchPeerInitialData.mockResolvedValue(peer);
  mocks.fetchPeerConfig.mockResolvedValue(peer.config);
});

describe('remote page data', () => {
  it('keeps the hosting instance locale and remote workspace data', async () => {
    const result = await buildRemotePageData(node);

    expect(mocks.loadMessagesServer).toHaveBeenCalledWith('en');
    expect(result.initialWorkspace).toEqual(peer.workspace);
    expect(result.initialConfig).toMatchObject({ appTheme: 'dark', hasAuthPassword: false, locale: 'en', remote: true, localBase: true });
    expect(result.remoteError).toBeNull();
  });

  it('hydrates hosting local settings while isolating unset remote appearance and clocks', async () => {
    resetConfigHydrationBaselines();
    useConfigStore.setState({ locale: 'en', hasAuthPassword: false, notificationsEnabled: true, customCSS: '', appTheme: null });
    mocks.getConfig.mockResolvedValue({
      locale: 'zh-CN',
      authPassword: 'hash',
      notificationsEnabled: false,
      customCSS: 'body { color: red; }',
      appTheme: 'light',
      updatedAt: '2099-01-01T00:00:00.000Z',
    });
    mocks.fetchPeerInitialData.mockResolvedValue({
      ...peer,
      config: { appTheme: 'dark', locale: 'ko', updatedAt: '2026-01-01T00:00:00.000Z' },
    });

    const result = await buildRemotePageData(node);
    useConfigStore.getState().hydrate(result.initialConfig);

    expect(useConfigStore.getState().locale).toBe('zh-CN');
    expect(useConfigStore.getState().hasAuthPassword).toBe(true);
    expect(useConfigStore.getState().notificationsEnabled).toBe(false);
    expect(useConfigStore.getState().appTheme).toBe('dark');
    expect(useConfigStore.getState().customCSS).toBe('');

    // Subsequent remote sync with B's clock (earlier than A's 2099) must still apply and keep A's locale.
    useConfigStore.getState().hydrate({
      appTheme: 'system',
      remote: true,
      updatedAt: '2026-01-02T00:00:00.000Z',
    });
    expect(useConfigStore.getState().appTheme).toBe('system');
    expect(useConfigStore.getState().locale).toBe('zh-CN');
    resetConfigHydrationBaselines();
  });

  it('does not present the remote instance as passwordless when it is offline', async () => {
    mocks.fetchPeerInitialData.mockRejectedValue(
      new RemoteNodeClientError({ code: 'NODE_UNREACHABLE', message: 'down' }),
    );

    const result = await buildRemotePageData(node);

    expect(result.remoteError).toMatchObject({ code: 'NODE_UNREACHABLE' });
    expect(result.initialConfig).toMatchObject({ locale: 'en', hasAuthPassword: false });
    expect(result.initialWorkspace.workspaces).toEqual([]);
  });
});

describe('secondary page remote config', () => {
  it('overlays the node appearance on the local config', async () => {
    const config = await buildRemoteSecondaryConfig(node);

    expect(mocks.fetchPeerConfig).toHaveBeenCalledWith(node, { timeoutMs: 1500 });
    expect(config).toMatchObject({ appTheme: 'dark', hasAuthPassword: false, locale: 'en', remote: true });
  });

  it('falls back to the local config when the node is unreachable', async () => {
    mocks.fetchPeerConfig.mockRejectedValue(
      new RemoteNodeClientError({ code: 'NODE_UNREACHABLE', message: 'down' }),
    );

    const config = await buildRemoteSecondaryConfig(node);

    expect(config).toMatchObject({ locale: 'en', hasAuthPassword: false });
    expect(config.appTheme).toBeUndefined();
  });
});
