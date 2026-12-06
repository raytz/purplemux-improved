import { withBase, withoutBase } from '@/lib/base-path';

/** 上传图片接口的应用内部路径前缀（不含 basePath）。 */
export const UPLOAD_IMAGE_PATH_PREFIX = '/api/uploads/';

/** 生成上传图片的对外地址（子路径部署时带 basePath 前缀）。 */
export const buildUploadImageUrl = (segments: string[]): string =>
  withBase(`${UPLOAD_IMAGE_PATH_PREFIX}${segments.map(encodeURIComponent).join('/')}`);

/**
 * 判断一个图片地址是否指向上传接口。
 * 子路径部署时地址形如 /purplemux/api/uploads/...，需要先剥掉前缀再判断，
 * 否则带前缀的地址不会被识别（例如消息匹配时的 imageCount 统计）。
 */
export const isUploadImageUrl = (url: unknown): boolean =>
  typeof url === 'string' && withoutBase(url).startsWith(UPLOAD_IMAGE_PATH_PREFIX);

/**
 * 从上传接口地址里取出应用内部路径（与 basePath 无关），再拼出当前部署下的地址。
 *
 * 草稿的 thumbnail 是「保存当时」的部署前缀下的地址，换过 basePath 后
 * 它会指向不存在的路径。去掉任意前缀后取 '/api/uploads/...' 这段
 * 应用内部路径重新拼接，得到当前部署下可用的地址。
 *
 * 无法识别上传路径时返回 undefined。
 */
export const uploadImageUrlFromAnyPrefix = (url: unknown): string | undefined => {
  if (typeof url !== 'string') return undefined;
  const suffixStart = url.search(/[?#]/);
  const pathname = suffixStart < 0 ? url : url.slice(0, suffixStart);
  const marker = pathname.indexOf(UPLOAD_IMAGE_PATH_PREFIX);
  if (marker < 0) return undefined;
  // marker 处是 '/api/uploads/' 的起始斜杠，其后是各段路径
  const raw = pathname.slice(marker + UPLOAD_IMAGE_PATH_PREFIX.length).split('/').filter(Boolean);
  if (!raw.length) return undefined;
  if (pathname.startsWith(withBase(UPLOAD_IMAGE_PATH_PREFIX))) return url;
  // 草稿里的地址已经是 percent-encoded，重建前先解码，
  // 否则 '%20' 会被再次编码成 '%2520'。
  const segments = raw.map((segment) => {
    try {
      return decodeURIComponent(segment);
    } catch {
      return segment;
    }
  });
  try {
    return buildUploadImageUrl(segments) + url.slice(pathname.length);
  } catch {
    return undefined;
  }
};
