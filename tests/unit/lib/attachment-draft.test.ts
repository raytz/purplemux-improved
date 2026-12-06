import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadAttachmentDraft, saveAttachmentDraft } from '@/lib/attachment-draft';

afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });
describe('attachment drafts', () => {
  it('restores uploaded thumbnails per tab and clears sent or removed attachments', () => {
    const data = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => data.get(key) ?? null,
      setItem: (key: string, value: string) => data.set(key, value),
      removeItem: (key: string) => data.delete(key),
    });
    const attachment = { id: '1', path: '/uploads/image.png', filename: 'image.png', thumbnail: '/api/uploads/ws/tab/image.png' };
    saveAttachmentDraft('tab1', [attachment]);
    expect(loadAttachmentDraft('tab1')).toEqual([attachment]);
    expect(loadAttachmentDraft('tab2')).toEqual([]);
    saveAttachmentDraft('tab1', []);
    expect(loadAttachmentDraft('tab1')).toEqual([]);
    saveAttachmentDraft('tab1', [{ ...attachment, thumbnail: 'blob:expired' }]);
    expect(loadAttachmentDraft('tab1')).toEqual([]);
  });
  it('handles corrupt or inaccessible browser storage', () => {
    vi.stubGlobal('localStorage', { getItem: () => '{bad' });
    expect(loadAttachmentDraft('tab')).toEqual([]);
    vi.stubGlobal('localStorage', { getItem: () => { throw new Error(); } });
    expect(loadAttachmentDraft('tab')).toEqual([]);
    expect(() => saveAttachmentDraft('tab', [])).not.toThrow();
  });

  it('restores valid drafts on both sides of malformed entries', () => {
    vi.stubEnv('NEXT_PUBLIC_BASE_PATH', '/purplemux');
    const current = { id: '1', path: '/uploads/a.png', filename: 'a.png', thumbnail: '/purplemux/api/uploads/a.png?v=2' };
    const previous = { id: '2', path: '/uploads/b c.png', filename: 'b c.png', thumbnail: '/old/api/uploads/b%20c.png?v=2#part' };
    const entries = [
      current, null, 12, 'text', {}, { ...current, thumbnail: 5 }, { ...current, id: null },
      { thumbnail: previous.thumbnail }, { ...previous, path: false }, { ...previous, filename: null },
      { ...previous, thumbnail: '/old/api/uploads/\ud800.png' }, previous,
    ];
    vi.stubGlobal('localStorage', { getItem: () => JSON.stringify(entries) });
    expect(loadAttachmentDraft('tab')).toEqual([
      current, { ...previous, thumbnail: '/purplemux/api/uploads/b%20c.png?v=2#part' },
    ]);
  });

  it('restores thumbnails saved under a sub-path prefix', () => {
    const data = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => data.get(key) ?? null,
      setItem: (key: string, value: string) => data.set(key, value),
      removeItem: (key: string) => data.delete(key),
    });
    vi.stubEnv('NEXT_PUBLIC_BASE_PATH', '/purplemux');
    const attachment = { id: '1', path: '/uploads/image.png', filename: 'image.png', thumbnail: '/purplemux/api/uploads/ws/tab/image.png' };
    saveAttachmentDraft('tab1', [attachment]);
    expect(loadAttachmentDraft('tab1')).toEqual([attachment]);
  });

  it('restores drafts written before the sub-path prefix was applied', () => {
    const data = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => data.get(key) ?? null,
      setItem: (key: string, value: string) => data.set(key, value),
      removeItem: (key: string) => data.delete(key),
    });
    vi.stubEnv('NEXT_PUBLIC_BASE_PATH', '/purplemux');
    const attachment = { id: '1', path: '/uploads/image.png', filename: 'image.png', thumbnail: '/api/uploads/ws/tab/image.png' };
    saveAttachmentDraft('tab1', [attachment]);
    // 旧草稿的缩略图指向根路径，子路径部署下会 404；
    // 恢复时重建为当前部署前缀，其余字段保持不变。
    expect(loadAttachmentDraft('tab1')).toEqual([
      { ...attachment, thumbnail: '/purplemux/api/uploads/ws/tab/image.png' },
    ]);
  });

  it('restores drafts written under a previous sub-path prefix', () => {
    const data = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => data.get(key) ?? null,
      setItem: (key: string, value: string) => data.set(key, value),
      removeItem: (key: string) => data.delete(key),
    });
    vi.stubEnv('NEXT_PUBLIC_BASE_PATH', '/purplemux');
    // 换过 basePath 后，旧前缀的草稿也要能恢复并指向当前部署。
    const attachment = { id: '1', path: '/uploads/image.png', filename: 'image.png', thumbnail: '/old/api/uploads/ws/tab/image.png' };
    saveAttachmentDraft('tab1', [attachment]);
    expect(loadAttachmentDraft('tab1')).toEqual([
      { ...attachment, thumbnail: '/purplemux/api/uploads/ws/tab/image.png' },
    ]);
  });

  it('still rejects thumbnails that are not upload images', () => {
    const data = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => data.get(key) ?? null,
      setItem: (key: string, value: string) => data.set(key, value),
      removeItem: (key: string) => data.delete(key),
    });
    vi.stubEnv('NEXT_PUBLIC_BASE_PATH', '/purplemux');
    const attachment = { id: '1', path: '/uploads/image.png', filename: 'image.png', thumbnail: '/purplemux/api/session-files/report.html' };
    saveAttachmentDraft('tab1', [attachment]);
    expect(loadAttachmentDraft('tab1')).toEqual([]);
  });
});
