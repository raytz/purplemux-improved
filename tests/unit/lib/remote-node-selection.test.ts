// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { selectRemoteNode } from '@/hooks/use-remote-nodes';

afterEach(() => {
  vi.unstubAllGlobals();
  sessionStorage.clear();
});

describe('remote node selection', () => {
  it('clears the pending workspace when switching fails', async () => {
    sessionStorage.setItem('pmux:pending-workspace', 'ws_remote');
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: false,
      json: async () => ({ error: 'unsupported' }),
    }));

    await expect(selectRemoteNode('node_abcdefgh1234', { workspaceId: 'ws_remote' }))
      .rejects.toThrow('unsupported');

    expect(sessionStorage.getItem('pmux:pending-workspace')).toBeNull();
  });
});
