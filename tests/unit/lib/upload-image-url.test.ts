import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildUploadImageUrl, isUploadImageUrl, uploadImageUrlFromAnyPrefix } from '@/lib/upload-image-url';

afterEach(() => vi.unstubAllEnvs());

describe('upload image URLs', () => {
  it('builds root paths when no sub-path is configured', () => {
    vi.stubEnv('NEXT_PUBLIC_BASE_PATH', '');
    expect(buildUploadImageUrl(['ws-1', 'tab-1', 'image name.png']))
      .toBe('/api/uploads/ws-1/tab-1/image%20name.png');
  });

  it('prefixes the built URL with the configured sub-path', () => {
    vi.stubEnv('NEXT_PUBLIC_BASE_PATH', '/purplemux');
    expect(buildUploadImageUrl(['ws-1', 'tab-1', 'image.png']))
      .toBe('/purplemux/api/uploads/ws-1/tab-1/image.png');
  });

  it('recognizes upload URLs with and without the sub-path prefix', () => {
    vi.stubEnv('NEXT_PUBLIC_BASE_PATH', '/purplemux');
    expect(isUploadImageUrl('/api/uploads/ws/tab/image.png')).toBe(true);
    expect(isUploadImageUrl('/purplemux/api/uploads/ws/tab/image.png')).toBe(true);
    expect(isUploadImageUrl('/purplemux/api/session-files/ws/report.html')).toBe(false);
    expect(isUploadImageUrl('data:image/png;base64,AAAA')).toBe(false);
  });

  it('does not treat a lookalike prefix as the sub-path', () => {
    vi.stubEnv('NEXT_PUBLIC_BASE_PATH', '/purplemux');
    expect(isUploadImageUrl('/purplemuxology/api/uploads/image.png')).toBe(false);
  });

  it('rebuilds drafts without double-encoding path segments', () => {
    vi.stubEnv('NEXT_PUBLIC_BASE_PATH', '/purplemux');
    expect(uploadImageUrlFromAnyPrefix('/purplemux/api/uploads/ws/tab/image%20name.png'))
      .toBe('/purplemux/api/uploads/ws/tab/image%20name.png');
    expect(uploadImageUrlFromAnyPrefix('/api/uploads/ws/tab/%E5%9B%BE.png'))
      .toBe('/purplemux/api/uploads/ws/tab/%E5%9B%BE.png');
  });

  it('rebuilds drafts saved under a previous prefix', () => {
    vi.stubEnv('NEXT_PUBLIC_BASE_PATH', '/purplemux');
    expect(uploadImageUrlFromAnyPrefix('/old/api/uploads/ws/tab/image.png'))
      .toBe('/purplemux/api/uploads/ws/tab/image.png');
    expect(uploadImageUrlFromAnyPrefix('/purplemux/api/session-files/report.html')).toBeUndefined();
  });

  it.each([null, undefined, 42])('ignores non-string input %s', (value) => {
    expect(isUploadImageUrl(value)).toBe(false);
    expect(uploadImageUrlFromAnyPrefix(value)).toBeUndefined();
  });

  it('only searches the pathname and preserves the entire suffix', () => {
    vi.stubEnv('NEXT_PUBLIC_BASE_PATH', '/new');
    expect(uploadImageUrlFromAnyPrefix('/old/api/uploads/a%3Fb%23c.png?v=%2Fdir/file#part'))
      .toBe('/new/api/uploads/a%3Fb%23c.png?v=%2Fdir/file#part');
    expect(uploadImageUrlFromAnyPrefix('/old/api/uploads/a.png#part?detail'))
      .toBe('/new/api/uploads/a.png#part?detail');
    expect(uploadImageUrlFromAnyPrefix('/preview?file=/api/uploads/a.png')).toBeUndefined();
  });
});
