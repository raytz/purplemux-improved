import { isUploadImageUrl, uploadImageUrlFromAnyPrefix } from '@/lib/upload-image-url';

export interface IAttachmentDraft {
  id: string;
  path: string;
  filename: string;
  thumbnail: string;
}

const key = (tabId: string) => `pt-attachment-draft:${tabId}`;

export const loadAttachmentDraft = (tabId?: string): IAttachmentDraft[] => {
  if (!tabId) return [];
  try {
    const data: unknown = JSON.parse(localStorage.getItem(key(tabId)) ?? '[]');
    if (!Array.isArray(data)) return [];
    return data
      .filter((item): item is IAttachmentDraft => item !== null && typeof item === 'object' &&
        typeof item.id === 'string' && typeof item.path === 'string' &&
        typeof item.filename === 'string' && typeof item.thumbnail === 'string' &&
        // 缩略图指向上传接口即可接受（可能带着历史遗留的旧 basePath 前缀）。
        (isUploadImageUrl(item.thumbnail) || !!uploadImageUrlFromAnyPrefix(item.thumbnail)))
      .map((item) => ({ ...item, thumbnail: restoreThumbnail(item) }));
  } catch { return []; }
};

/**
 * 恢复草稿时重建缩略图地址。
 *
 * 草稿里的 thumbnail 是「保存当时」的部署前缀下的地址。换过 basePath 后
 * 它会指向不存在的路径，图片显示损坏。
 * 从它自身的 '/api/uploads/...' 段重建当前部署下的地址；
 * 无法重建时退回原值。
 */
const restoreThumbnail = (item: IAttachmentDraft): string => {
  return uploadImageUrlFromAnyPrefix(item.thumbnail) ?? item.thumbnail;
};

export const saveAttachmentDraft = (tabId: string | undefined, attachments: IAttachmentDraft[]) => {
  if (!tabId) return;
  try {
    if (attachments.length) localStorage.setItem(key(tabId), JSON.stringify(attachments));
    else localStorage.removeItem(key(tabId));
  } catch { /* Storage may be unavailable. */ }
};
