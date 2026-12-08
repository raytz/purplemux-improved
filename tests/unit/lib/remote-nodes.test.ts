import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  readFile: vi.fn(),
  writeFile: vi.fn(),
  rename: vi.fn(),
  chmod: vi.fn(),
  mkdir: vi.fn(),
  copyFile: vi.fn(),
  unlink: vi.fn(),
}));

vi.mock('fs/promises', () => ({
  default: {
    readFile: mocks.readFile,
    writeFile: mocks.writeFile,
    rename: mocks.rename,
    chmod: mocks.chmod,
    mkdir: mocks.mkdir,
    copyFile: mocks.copyFile,
    unlink: mocks.unlink,
  },
}));

vi.mock('@/lib/logger', () => ({
  createLogger: () => ({ warn: vi.fn(), info: vi.fn(), debug: vi.fn(), error: vi.fn() }),
}));

import {
  createRemoteNode,
  deleteRemoteNode,
  getRemoteNode,
  listRemoteNodes,
  lookupRemoteNode,
  RemoteNodeValidationError,
  updateRemoteNode,
} from '@/lib/remote-nodes';

const resetCache = () => {
  const state = globalThis as unknown as Record<string, unknown>;
  delete state.__ptRemoteNodes;
};

beforeEach(() => {
  vi.resetAllMocks();
  resetCache();
  mocks.readFile.mockRejectedValue(Object.assign(new Error('missing'), { code: 'ENOENT' }));
  mocks.writeFile.mockResolvedValue(undefined);
  mocks.rename.mockResolvedValue(undefined);
  mocks.chmod.mockResolvedValue(undefined);
  mocks.mkdir.mockResolvedValue(undefined);
  mocks.copyFile.mockResolvedValue(undefined);
  mocks.unlink.mockResolvedValue(undefined);
});

describe('remote node registry', () => {
  it('creates a node and stores it with owner-only permissions', async () => {
    const node = await createRemoteNode({ name: 'Home', baseUrl: 'https://home.ts.net:8022/', token: ' tok ' });

    expect(node.name).toBe('Home');
    expect(node.baseUrl).toBe('https://home.ts.net:8022');
    expect(node.token).toBe('tok');
    expect(node.id).toMatch(/^node_[A-Za-z0-9_-]{8,32}$/);

    expect(mocks.writeFile).toHaveBeenCalledTimes(1);
    const [, content, options] = mocks.writeFile.mock.calls[0];
    expect(options).toMatchObject({ mode: 0o600 });
    expect(content).toContain('"token": "tok"');
    expect(mocks.chmod).toHaveBeenCalledWith(expect.stringContaining('remote-nodes.json.tmp'), 0o600);
    expect(mocks.chmod.mock.invocationCallOrder[0]).toBeLessThan(mocks.rename.mock.invocationCallOrder[0]);
  });

  it('rejects invalid input with a dedicated error code', async () => {
    await expect(createRemoteNode({ name: '', baseUrl: 'https://a.test', token: 'x' }))
      .rejects.toMatchObject({ code: 'NODE_INVALID_NAME' });
    await expect(createRemoteNode({ name: 'a', baseUrl: 'ftp://a.test', token: 'x' }))
      .rejects.toMatchObject({ code: 'NODE_INVALID_URL' });
    await expect(createRemoteNode({ name: 'a', baseUrl: 'https://a.test', token: '  ' }))
      .rejects.toMatchObject({ code: 'NODE_INVALID_TOKEN' });
    expect(mocks.writeFile).not.toHaveBeenCalled();
  });

  it('keeps the existing token when the update omits it', async () => {
    const node = await createRemoteNode({ name: 'Home', baseUrl: 'https://home.ts.net', token: 'first' });
    const updated = await updateRemoteNode(node.id, { name: 'Home 2', token: '' });

    expect(updated.name).toBe('Home 2');
    expect(updated.token).toBe('first');
    expect(await getRemoteNode(node.id)).toMatchObject({ token: 'first' });
    await expect(updateRemoteNode(node.id, { token: 123 as unknown as string }))
      .rejects.toMatchObject({ code: 'NODE_INVALID_TOKEN' });
  });

  it('rejects updates for unknown nodes', async () => {
    await expect(updateRemoteNode('node_missing0000', { name: 'x' }))
      .rejects.toMatchObject({ code: 'NODE_NOT_FOUND' });
  });

  it('deletes nodes and reports unknown ids', async () => {
    const node = await createRemoteNode({ name: 'Home', baseUrl: 'https://home.ts.net', token: 'tok' });
    expect(await deleteRemoteNode(node.id)).toBe(true);
    expect(await deleteRemoteNode(node.id)).toBe(false);
    expect(await listRemoteNodes()).toEqual([]);
  });

  it('starts empty and preserves a backup when the stored file is corrupted', async () => {
    mocks.readFile.mockResolvedValue('{not json');
    expect(await listRemoteNodes()).toEqual([]);
    expect(mocks.copyFile).toHaveBeenCalledTimes(1);
  });

  it('drops stored entries that fail validation', async () => {
    mocks.readFile.mockResolvedValue(JSON.stringify({
      version: 1,
      nodes: [
        { id: 'node_valid12345', name: 'ok', baseUrl: 'https://ok.test', token: 'tok' },
        { id: 'bad id', name: 'bad', baseUrl: 'https://bad.test', token: 'tok' },
      ],
    }));
    const nodes = await listRemoteNodes();
    expect(nodes).toHaveLength(1);
    expect(nodes[0].id).toBe('node_valid12345');
  });

  it('retains historical invalid tokens so requests cannot silently fall back locally', async () => {
    mocks.readFile.mockResolvedValue(JSON.stringify({
      version: 1,
      nodes: [{ id: 'node_invalid1234', name: 'legacy', baseUrl: 'https://legacy.test', token: 'bad\nvalue' }],
    }));

    const node = await getRemoteNode('node_invalid1234');
    expect(node?.token).toBe('bad\nvalue');
  });
  it('surfaces validation errors as RemoteNodeValidationError', async () => {
    const error = await createRemoteNode({ name: '', baseUrl: 'https://a.test', token: 'x' }).catch((e) => e);
    expect(error).toBeInstanceOf(RemoteNodeValidationError);
  });

  it('does not cache a failed read and refuses to overwrite the existing file', async () => {
    mocks.readFile.mockRejectedValue(Object.assign(new Error('too many open files'), { code: 'EMFILE' }));

    expect(await listRemoteNodes()).toEqual([]);
    expect(await listRemoteNodes()).toEqual([]);
    expect(mocks.readFile).toHaveBeenCalledTimes(2);

    await expect(createRemoteNode({ name: 'Home', baseUrl: 'https://home.ts.net', token: 'tok' }))
      .rejects.toThrow('refusing to overwrite');
    expect(mocks.writeFile).not.toHaveBeenCalled();
  });

  it('distinguishes an unreadable registry from a missing node', async () => {
    mocks.readFile.mockRejectedValue(Object.assign(new Error('permission denied'), { code: 'EACCES' }));

    expect(await lookupRemoteNode('node_valid12345')).toEqual({ node: null, readable: false });
  });

  it('does not let a stale read overwrite a newer write cache', async () => {
    const stored = JSON.stringify({
      version: 1,
      nodes: [{ id: 'node_valid12345', name: 'keep', baseUrl: 'https://keep.test', token: 'tok' }],
    });
    let releaseRead!: (value: string) => void;
    const staleRead = new Promise<string>((resolve) => { releaseRead = resolve; });
    mocks.readFile.mockImplementationOnce(() => staleRead).mockResolvedValue(stored);

    const pendingRead = listRemoteNodes();
    const created = await createRemoteNode({ name: 'new', baseUrl: 'https://new.test', token: 'new-token' });
    releaseRead(stored);
    await pendingRead;

    expect(await getRemoteNode(created.id)).toMatchObject({ name: 'new', token: 'new-token' });
  });

  it('recovers when a transient read failure clears', async () => {
    const stored = JSON.stringify({
      version: 1,
      nodes: [{ id: 'node_valid12345', name: 'keep', baseUrl: 'https://keep.test', token: 'tok' }],
    });
    mocks.readFile
      .mockRejectedValueOnce(Object.assign(new Error('busy'), { code: 'EBUSY' }))
      .mockResolvedValue(stored);

    expect(await listRemoteNodes()).toEqual([]);
    expect((await listRemoteNodes()).map((node) => node.name)).toEqual(['keep']);
  });
});
