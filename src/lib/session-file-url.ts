import type { IEditorFileLocation } from '@/lib/editor-url';
import { isSafeInternalPath, withBase } from '@/lib/base-path';

export const buildSessionFileUrl = (file: IEditorFileLocation): string =>
  withBase(`/api/session-files${file.path.split('/').map(encodeURIComponent).join('/')}?view=1${file.line ? `#L${file.line}` : ''}`);

export const getSessionFileReturnUrl = (value: unknown): string =>
  isSafeInternalPath(value) && /^\/(?:[?#]|$)/.test(value) ? value : '/';

export const buildSessionFilePreviewUrl = (file: IEditorFileLocation, returnTo: string): string => {
  const query = new URLSearchParams({ file: file.path, returnTo: getSessionFileReturnUrl(returnTo) });
  if (file.line) query.set('line', String(file.line));
  return withBase(`/file-preview?${query}`);
};
