import * as fs from 'fs';
import * as path from 'path';

const URL_SAFE_BASE_PATH = /^\/(?:[A-Za-z0-9._~-]+(?:\/[A-Za-z0-9._~-]+)*)?$/;

/** 归一化 basePath；不是 URL 安全的路径段序列时返回空字符串（按根路径处理）。 */
export const normalizeBasePath = (value: string): string => {
  const trimmed = value.trim();
  if (!trimmed || trimmed === '/') return '';
  const withSlash = trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
  const normalized = withSlash.replace(/\/+$/, '');
  if (!URL_SAFE_BASE_PATH.test(normalized)) return '';
  if (normalized.split('/').some((segment) => segment === '.' || segment === '..')) return '';
  return normalized;
};

/**
 * 读取构建产物里固化的 basePath，与服务端共用同一套校验规则。
 * 产物缺失或不合法时返回空字符串，保持与服务端一致的根路径行为。
 */
export const readBakedBasePath = (appDir: string): string => {
  for (const file of [
    path.join(appDir, '.next', 'standalone', '.next', 'required-server-files.json'),
    path.join(appDir, '.next', 'required-server-files.json'),
  ]) {
    try {
      const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
      const basePath = parsed?.config?.basePath;
      if (typeof basePath !== 'string') continue;
      const normalized = normalizeBasePath(basePath);
      if (normalized) return normalized;
    } catch {
      // 产物不存在：尝试下一个候选
    }
  }
  return '';
};
