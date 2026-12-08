import { afterEach, describe, expect, it, vi } from 'vitest';
import useConfigStore, { resetConfigHydrationBaselines } from '@/hooks/use-config-store';
import useRemoteNodeStore from '@/hooks/use-remote-node-store';
import type { IRemoteNodePublic } from '@/lib/remote-node-protocol';

const node: IRemoteNodePublic = {
  id: 'node_abcdefgh1234',
  name: 'Home',
  baseUrl: 'http://10.0.0.2:8022',
  hasToken: true,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};

afterEach(() => {
  vi.unstubAllGlobals();
  useRemoteNodeStore.getState().setActiveNode(null, null);
  resetConfigHydrationBaselines();
});

describe('remote node locale handling', () => {
  it('does not let a remote config sync override the hosting locale', () => {
    useConfigStore.setState({ locale: 'zh-CN' });
    useRemoteNodeStore.getState().setActiveNode(node.id, node);

    useConfigStore.getState().hydrate({ locale: 'en', updatedAt: '2099-01-01T00:00:00.000Z' });

    expect(useConfigStore.getState().locale).toBe('zh-CN');
  });

  it('recognizes a projected remote config before active-node hydration completes', () => {
    useConfigStore.setState({ locale: 'zh-CN', notificationsEnabled: true });

    useConfigStore.getState().hydrate({
      appTheme: 'remote-theme',
      remote: true,
    });

    expect(useConfigStore.getState().locale).toBe('zh-CN');
    expect(useConfigStore.getState().notificationsEnabled).toBe(true);
    expect(useConfigStore.getState().appTheme).toBe('remote-theme');
  });

  it('orders remote payloads against each other instead of replaying an older one', () => {
    useConfigStore.setState({ appTheme: 'local-theme' });
    useRemoteNodeStore.getState().setActiveNode(node.id, node);

    useConfigStore.getState().hydrate({ appTheme: 'newer', remote: true, updatedAt: '2026-12-08T10:00:00.000Z' });
    useConfigStore.getState().hydrate({ appTheme: 'older', remote: true, updatedAt: '2026-12-08T09:00:00.000Z' });

    expect(useConfigStore.getState().appTheme).toBe('newer');
  });

  it('applies an explicit null theme from a remote payload', () => {
    useConfigStore.setState({ appTheme: 'local-theme' });
    useRemoteNodeStore.getState().setActiveNode(node.id, node);

    useConfigStore.getState().hydrate({ appTheme: null, remote: true });

    expect(useConfigStore.getState().appTheme).toBeNull();
  });

  it('applies a remote payload whose node clock runs behind local writes', () => {
    useConfigStore.setState({ appTheme: 'local-theme' });
    useConfigStore.getState().hydrate({ locale: 'en', updatedAt: '2026-12-08T10:00:00.000Z' });

    useConfigStore.getState().hydrate({
      appTheme: 'remote-theme',
      remote: true,
      updatedAt: '2026-12-08T09:00:00.000Z',
    });

    expect(useConfigStore.getState().appTheme).toBe('remote-theme');
  });


  it('keeps local-only configuration out of remote runtime hydration', () => {
    useConfigStore.setState({
      appTheme: 'local-theme',
      codexEnvironment: { ANTHROPIC_AUTH_TOKEN: 'local-secret' },
      notificationsEnabled: true,
      editorUrl: 'http://local-editor',
      locale: 'zh-CN',
    });
    useRemoteNodeStore.getState().setActiveNode(node.id, node);

    useConfigStore.getState().hydrate({
      appTheme: 'remote-theme',
      codexEnvironment: { ANTHROPIC_AUTH_TOKEN: 'remote-secret' },
      notificationsEnabled: false,
      editorUrl: 'http://remote-editor',
      locale: 'en',
      fontSize: 'large',
      updatedAt: '2300-01-03T00:00:00.000Z',
    });

    const state = useConfigStore.getState();
    expect(state.appTheme).toBe('remote-theme');
    expect(state.fontSize).toBe('large');
    expect(state.codexEnvironment).toEqual({ ANTHROPIC_AUTH_TOKEN: 'local-secret' });
    expect(state.notificationsEnabled).toBe(true);
    expect(state.editorUrl).toBe('http://local-editor');
    expect(state.locale).toBe('zh-CN');
  });
  it('applies locale changes from the local instance', () => {
    useConfigStore.setState({ locale: 'zh-CN' });

    useConfigStore.getState().hydrate({ locale: 'ja', updatedAt: '2400-01-01T00:00:00.000Z' });

    expect(useConfigStore.getState().locale).toBe('ja');
  });

  it('persists locale through the local-only endpoint', () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true });
    vi.stubGlobal('fetch', fetchMock);

    useConfigStore.getState().setLocale('fr');

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toBe('/api/config/locale');
    expect(JSON.parse(fetchMock.mock.calls[0][1].body as string)).toEqual({ locale: 'fr' });
    expect(useConfigStore.getState().locale).toBe('fr');
  });
});
