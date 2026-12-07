import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  fetchPeerInitialData: vi.fn(),
  getConfig: vi.fn(),
  loadMessagesServer: vi.fn(),
}));

vi.mock('@/lib/remote-node-client', async () => {
  const actual = await vi.importActual<typeof import('@/lib/remote-node-client')>('@/lib/remote-node-client');
  return { ...actual, fetchPeerInitialData: mocks.fetchPeerInitialData };
});
vi.mock('@/lib/config-store', () => ({ getConfig: mocks.getConfig }));
vi.mock('@/lib/load-messages', () => ({ loadMessagesServer: mocks.loadMessagesServer }));

import { RemoteNodeClientError } from '@/lib/remote-node-client';
import { buildRemotePageData } from '@/lib/remote-node-page';
import type { IRemoteNode } from '@/lib/remote-node-protocol';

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
});

describe('remote page data', () => {
  it('keeps the hosting instance locale and remote workspace data', async () => {
    const result = await buildRemotePageData(node);

    expect(mocks.loadMessagesServer).toHaveBeenCalledWith('en');
    expect(result.initialWorkspace).toEqual(peer.workspace);
    expect(result.initialConfig).toMatchObject({ appTheme: 'dark', hasAuthPassword: false, locale: 'en' });
    expect(result.remoteError).toBeNull();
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
