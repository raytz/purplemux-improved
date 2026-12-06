/* eslint-disable @typescript-eslint/no-require-imports */
const { test, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { readBasePath, readBakedBasePath, resolveBasePath, normalizeBasePath, isUrlSafeBasePath } =
  require('../../scripts/read-base-path.cjs');

let workspace;
let home;
let originalHome;

beforeEach(() => {
  workspace = fs.mkdtempSync(path.join(os.tmpdir(), 'pmux-base-path-'));
  home = fs.mkdtempSync(path.join(os.tmpdir(), 'pmux-base-home-'));
  originalHome = process.env.HOME;
  process.env.HOME = home;
  process.env.USERPROFILE = home;
});

afterEach(() => {
  if (originalHome === undefined) delete process.env.HOME;
  else process.env.HOME = originalHome;
  if (originalHome === undefined) delete process.env.USERPROFILE;
  else process.env.USERPROFILE = originalHome;
  fs.rmSync(workspace, { recursive: true, force: true });
  fs.rmSync(home, { recursive: true, force: true });
});

const writeArtifact = (dir, basePath) => {
  const file = path.join(dir, '.next', 'standalone', '.next', 'required-server-files.json');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify({ version: 1, config: { basePath } }));
  return file;
};

test('normalizeBasePath canonicalizes user supplied values', () => {
  assert.equal(normalizeBasePath('/purplemux'), '/purplemux');
  assert.equal(normalizeBasePath('purplemux'), '/purplemux');
  assert.equal(normalizeBasePath('/purplemux/'), '/purplemux');
  assert.equal(normalizeBasePath('/'), '');
  assert.equal(normalizeBasePath(''), '');
  assert.equal(normalizeBasePath(undefined), '');
});

test('readBasePath prefers the workspace config file over the user config', () => {
  fs.mkdirSync(path.join(home, '.purplemux'), { recursive: true });
  fs.writeFileSync(path.join(home, '.purplemux', 'config.json'), JSON.stringify({ basePath: '/from-home' }));
  assert.equal(readBasePath(workspace), '/from-home');
  fs.writeFileSync(path.join(workspace, 'purplemux.config.json'), JSON.stringify({ basePath: '/from-workspace' }));
  assert.equal(readBasePath(workspace), '/from-workspace');
});

test('readBakedBasePath reads the standalone build artifact', () => {
  writeArtifact(workspace, '/purplemux');
  assert.equal(readBakedBasePath(workspace), '/purplemux');
});

test('readBakedBasePath falls back to the plain build artifact', () => {
  const file = path.join(workspace, '.next', 'required-server-files.json');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify({ version: 1, config: { basePath: '/plain' } }));
  assert.equal(readBakedBasePath(workspace), '/plain');
});

test('readBakedBasePath returns undefined when there is no build artifact', () => {
  assert.equal(readBakedBasePath(workspace), undefined);
});

test('resolveBasePath prefers the build artifact over the config file', () => {
  writeArtifact(workspace, '/purplemux');
  fs.writeFileSync(path.join(workspace, 'purplemux.config.json'), JSON.stringify({ basePath: '/from-config' }));
  const resolved = resolveBasePath(workspace);
  assert.equal(resolved.basePath, '/purplemux');
  assert.equal(resolved.baked, '/purplemux');
  assert.equal(resolved.configured, '/from-config');
});

test('resolveBasePath ignores the build artifact when it is disabled', () => {
  writeArtifact(workspace, '/purplemux');
  fs.writeFileSync(path.join(workspace, 'purplemux.config.json'), JSON.stringify({ basePath: '/from-config' }));
  const resolved = resolveBasePath(workspace, { useBuildArtifact: false });
  assert.equal(resolved.basePath, '/from-config');
  assert.equal(resolved.baked, undefined);
});

test('isUrlSafeBasePath accepts URL-safe path segments only', () => {
  assert.equal(isUrlSafeBasePath('/purplemux'), true);
  assert.equal(isUrlSafeBasePath('/a/b'), true);
  assert.equal(isUrlSafeBasePath('/a_b-c.d~e'), true);
  assert.equal(isUrlSafeBasePath('/'), true);
  assert.equal(isUrlSafeBasePath(''), true);

  // 非 ASCII 会被 percent-encode，与 URL 解析后的 pathname 对不上
  assert.equal(isUrlSafeBasePath('/工作台'), false);
  // '#' 之后的内容在 URL 解析时被当成 fragment 截断
  assert.equal(isUrlSafeBasePath('/a#b'), false);
  // '?' 会被当成 query
  assert.equal(isUrlSafeBasePath('/a?b'), false);
  assert.equal(isUrlSafeBasePath('/a b'), false);
  assert.equal(isUrlSafeBasePath('/a\\b'), false);
  // '.' / '..' 段会被浏览器规范化掉，与运行期原始前缀对不上
  assert.equal(isUrlSafeBasePath('/.'), false);
  assert.equal(isUrlSafeBasePath('/..'), false);
  assert.equal(isUrlSafeBasePath('/a/../b'), false);
});

test('readBasePath ignores a basePath that is not URL safe', () => {
  fs.writeFileSync(path.join(workspace, 'purplemux.config.json'), JSON.stringify({ basePath: '/工作台' }));
  assert.equal(readBasePath(workspace), '');
});

test('readBasePath warns when basePath is not a string', () => {
  fs.writeFileSync(path.join(workspace, 'purplemux.config.json'), JSON.stringify({ basePath: 123 }));
  const warnings = [];
  const originalWarn = console.warn;
  console.warn = (message) => warnings.push(String(message));
  try {
    assert.equal(readBasePath(workspace), '');
  } finally {
    console.warn = originalWarn;
  }
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /必须是字符串/);
});

test('readBasePath warns on a malformed config file instead of silently skipping it', () => {
  fs.writeFileSync(path.join(workspace, 'purplemux.config.json'), '{not json');
  const warnings = [];
  const originalWarn = console.warn;
  console.warn = (message) => warnings.push(String(message));
  try {
    assert.equal(readBasePath(workspace), '');
  } finally {
    console.warn = originalWarn;
  }
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /不是合法的 JSON/);
});
