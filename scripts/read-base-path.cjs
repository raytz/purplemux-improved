/**
 * 读取部署用的 basePath（子路径挂载点）。
 *
 * 配置文件优先级：
 *   1. <appDir>/purplemux.config.json 的 basePath
 *   2. ~/.purplemux/config.json 的 basePath（用户级覆盖）
 *   3. 空字符串 = 部署在域名根路径（默认，行为与历史版本一致）
 *
 * basePath 由 Next 在构建期固化，运行期必须以实际运行的构建产物为准，
 * 否则会出现「WebSocket 用新前缀、Next 页面路由用旧前缀」的错配。
 */
const fs = require('fs');
const path = require('path');
const os = require('os');

const normalizeBasePath = (value) => {
  if (typeof value !== 'string') return '';
  let s = value.trim();
  if (!s || s === '/') return '';
  if (!s.startsWith('/')) s = `/${s}`;
  return s.replace(/\/+$/, '');
};

/**
 * basePath 必须是 URL 安全的路径段序列。
 *
 * 运行期前缀要同时用于「拼接请求路径」和「与 URL 解析后的 pathname 比较」，
 * 因此必须满足：
 * - 只含 URL 安全字符（非 ASCII 会被 percent-encode，与 pathname 比较时对不上）；
 * - 不含 '#'（会被当成 fragment，其后内容在 URL 解析时被截断）；
 * - 不含 '?'（会被当成 query）、空格与控制字符。
 *
 * 不满足时返回 null，由调用方告警并拒绝该配置，
 * 而不是让前缀静默失效（表现为 WebSocket 全部连不上、页面 404）。
 */
const isUrlSafeBasePath = (value) => {
  if (typeof value !== 'string') return false;
  const s = value.trim();
  if (!s || s === '/') return true;
  if (!s.startsWith('/')) return false;
  const normalized = s.replace(/\/+$/, '');
  // 每一段都必须是 URL 安全字符（unreserved + 子分隔符里的连字符/点/下划线/~）
  if (!/^\/(?:[A-Za-z0-9._~-]+(?:\/[A-Za-z0-9._~-]+)*)?$/.test(normalized)) return false;
  // 纯 '.' / '..' 段会被浏览器规范化掉，运行期前缀与规范化后的 pathname 永远对不上
  return !normalized.split('/').some((segment) => segment === '.' || segment === '..');
};

const readBasePath = (root = process.cwd()) => {
  const candidates = [
    path.join(root, 'purplemux.config.json'),
    path.join(os.homedir(), '.purplemux', 'config.json'),
  ];
  for (const file of candidates) {
    let raw;
    try {
      raw = fs.readFileSync(file, 'utf8');
    } catch {
      /* 文件不存在：继续尝试下一个候选 */
      continue;
    }
    try {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object' && 'basePath' in parsed) {
        if (typeof parsed.basePath !== 'string') {
          console.warn(
            `[basePath] ${file} 的 basePath 必须是字符串，已忽略该配置（改为根路径部署）。`,
          );
          continue;
        }
        if (!isUrlSafeBasePath(parsed.basePath)) {
          console.warn(
            `[basePath] ${file} 的 basePath "${parsed.basePath}" 不是 URL 安全的路径，` +
            '已忽略该配置（改为根路径部署）。' +
            'basePath 只能包含字母、数字与 . _ ~ - 等 URL 安全字符，且不能包含 # ? 或空格。',
          );
          continue;
        }
        return normalizeBasePath(parsed.basePath);
      }
    } catch {
      /* 配置文件存在但不是合法 JSON：显式告警，不能与「文件缺失」混为一谈，
         否则解析失败会静默回退到根路径部署。 */
      console.warn(
        `[basePath] ${file} 不是合法的 JSON，已忽略该配置文件。`,
      );
    }
  }
  return '';
};

/**
 * 从构建产物里读取 Next 固化的 basePath。
 * 找不到（或产物里没有 basePath 字段）时返回 undefined，表示「没有构建产物信息」。
 *
 * @param {string} appDir 实际运行 standalone 产物的目录
 */
const readBakedBasePath = (appDir = process.cwd()) => {
  const candidates = [
    // 生产：standalone 产物自带 required-server-files.json（npm 包只发布 .next/standalone/）
    path.join(appDir, '.next', 'standalone', '.next', 'required-server-files.json'),
    // 非 standalone 构建或开发期残留产物
    path.join(appDir, '.next', 'required-server-files.json'),
  ];
  for (const file of candidates) {
    try {
      const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
      const baked = parsed?.config?.basePath;
      if (typeof baked === 'string') {
        if (!isUrlSafeBasePath(baked)) {
          console.warn(
            `[basePath] 构建产物 ${file} 的 basePath "${baked}" 不是 URL 安全的路径，已忽略。` +
            'basePath 只能包含字母、数字与 . _ ~ - 等 URL 安全字符，且不能包含 # ? 或空格。',
          );
          continue;
        }
        return normalizeBasePath(baked);
      }
    } catch {
      /* 产物不存在或不是合法 JSON：继续尝试下一个候选路径 */
    }
  }
  return undefined;
};

/**
 * 解析运行期应使用的 basePath。
 *
 * @param {string} appDir 读取配置文件的目录（生产为安装目录，开发为仓库根目录）
 * @param {{ useBuildArtifact?: boolean, artifactDir?: string }} options
 *   artifactDir：读取构建产物的目录，默认与 appDir 相同。
 *   Electron 下配置文件在 asar 内、产物在 asar.unpacked，两者可能不同。
 *   useBuildArtifact=false 时只认配置文件（开发期 Next 会重新读取 next.config，
 *   此时引用上一次构建的产物反而会造成前后端不一致）。
 * @returns {{ basePath: string, baked: string | undefined, configured: string }}
 */
const resolveBasePath = (appDir = process.cwd(), options = {}) => {
  const useBuildArtifact = options.useBuildArtifact !== false;
  const baked = useBuildArtifact ? readBakedBasePath(options.artifactDir || appDir) : undefined;
  const configured = readBasePath(appDir);
  return { basePath: baked ?? configured, baked, configured };
};

module.exports = {
  readBasePath,
  readBakedBasePath,
  resolveBasePath,
  normalizeBasePath,
  isUrlSafeBasePath,
};
