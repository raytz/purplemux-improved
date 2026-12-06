import { afterEach, describe, expect, it, vi } from 'vitest';
import useConfigStore from '@/hooks/use-config-store';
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
});

describe('remote node locale handling', () => {
  it('does not let a remote config sync override the hosting locale', () => {
    useConfigStore.setState({ locale: 'zh-CN' });
    useRemoteNodeStore.getState().setActiveNode(node.id, node);

    useConfigStore.getState().hydrate({ locale: 'en', updatedAt: '2099-01-01T00:00:00.000Z' });

    expect(useConfigStore.getState().locale).toBe('zh-CN');
  });

  it('applies locale changes from the local instance', () => {
    useConfigStore.setState({ locale: 'zh-CN' });

    useConfigStore.getState().hydrate({ locale: 'ja', updatedAt: '2099-01-02T00:00:00.000Z' });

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
