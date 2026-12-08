import { describe, expect, it } from 'vitest';
import { readCodexInputState } from '@/lib/codex-input-state';

const screen = (composer: string) => `Previous output\n\n${composer}\n\n  GPT-6 · Full Access\n  ? for shortcuts\n`;
const start = { x: 2, y: 2, width: 80 };
const border = '─'.repeat(80);
const borderedScreen = (composer: string, lowerBorder = border) =>
  `Previous output\n\x1b[38;2;128;128;128m${border}\n${composer}\n${lowerBorder}\n\x1b[39m  Context 20% used\n  ← for agents · ? for shortcuts\n\n`;

describe('Codex input state before queued paste', () => {
  it('accepts an empty composer and dimmed random placeholders', () => {
    expect(readCodexInputState(screen('› '), start)).toBe('empty');
    expect(readCodexInputState(screen('\x1b[1m›\x1b[0m\x1b[48;2;236;238;240m \x1b[2mAsk Codex to do anything\x1b[0m'), start)).toBe('empty');
    expect(readCodexInputState(screen('› \x1b[2;38;2;2;22;0mExplain this codebase\x1b[0m'), start)).toBe('empty');
  });

  it('accepts a bordered composer with the cursor on its dimmed placeholder', () => {
    const composer = '\x1b[1m\x1b[39m›\x1b[0m \x1b[2mAsk Codex to do anything\x1b[0m';
    expect(readCodexInputState(borderedScreen(composer, `\x1b[38;2;128;128;128m${border}`), start)).toBe('empty');
  });

  it('accepts the observed remaining-context status in a framed composer', () => {
    const rule = '─'.repeat(161);
    const input = '› \x1b[2mAsk Codex to do anything\x1b[0m';
    const footer = '  GPT-6.2-Astra · Codex · home-server high · Context 43% left · feature-branch · weekly 8% left · Standard';
    const shortcuts = '  ← for agents · ? for shortcuts    ⚠ 3 warnings · f2 to view';
    const snapshot = `output\n${rule}\n${input}\n${rule}\n${footer}\n${shortcuts}`;
    const cursor = { x: 2, y: 2, width: 161 };
    expect(readCodexInputState(snapshot, cursor)).toBe('empty');
    expect(readCodexInputState(snapshot.replace(footer, '  Context 43% left'), cursor)).toBe('empty');
    expect(readCodexInputState(snapshot.replace(footer, '  Context unknown'), cursor)).toBe('unknown');
    expect(readCodexInputState(snapshot.replace(input, '› actual draft'), cursor)).toBe('occupied');
    expect(readCodexInputState(snapshot.replace(footer, `${footer}\n  unknown output`), cursor)).toBe('unknown');
    expect(readCodexInputState(snapshot.replace(footer, `${rule}\n${footer}`), cursor)).toBe('occupied');
  });

  const mobileBorder = '─'.repeat(50);
  const mobileStatus = '  GPT-6.1 Terra · Codex xhigh · Full Access ·\n  never · Context 49% used · 4.06M used · 创建';
  const shortcuts = '  ← for agents · ? for shortcuts';
  const mobileScreen = (footer: string) =>
    `${mobileBorder}\n› \x1b[2mAsk Codex to do anything\x1b[0m\n${mobileBorder}\n${footer}\n${shortcuts}`;
  const mobileCursor = { x: 2, y: 1, width: 50 };
  const title = '创建 GitHub tag 发布 v0.5.4';
  const longTitleRow = '标题'.repeat(11);

  it.each([
    [`${mobileStatus}\n  GitHub tag 发布 v0.5.4`, `${title} | purplemux`],
    [`${mobileStatus.replace('Context 49% used', 'Context 43% left')}\n  GitHub tag 发布 v0.5.4`, `${title} | purplemux`],
    [[mobileStatus, ...Array<string>(5).fill(`  ${longTitleRow}`), '  验证发布'].join('\n'), `创建${longTitleRow.repeat(5)}验证发布`],
    ['  GPT-6.1 Terra · Codex xhigh · Full Access\n  Context 50% used', ''],
    ['  GPT-6.1 Terra · Codex xhigh · Full Access\n  Context 49% used · 4.06M used · 创建新的项目\n  GitHub tag 发布', '创建新的项目 GitHub tag 发布'],
  ])('accepts a narrow framed composer with a verified footer (case %#)', (status, paneTitle) => {
    expect(readCodexInputState(mobileScreen(status), mobileCursor, paneTitle)).toBe('empty');
  });

  it.each([
    ['Network error · retrying', title],
    ['Unrelated output', title],
    ['GitHub tag 发布 v0.5.4', '其他会话'],
    ['GitHub tag 发布 v0.5.4', `${title} | 另一个标题片段 | purplemux`],
    ['GitHub tag 发布 v0.5.4', `${title}修订`],
    ['GitHub tag 发布 v0.5.4', ''],
  ])('retains ambiguous continuation rows (case %#)', (continuation, paneTitle) => {
    expect(readCodexInputState(mobileScreen(`${mobileStatus}\n  ${continuation}`), mobileCursor, paneTitle)).toBe('unknown');
  });

  it('protects a draft and an incomplete frame above the wrapped status', () => {
    const snapshot = mobileScreen(`${mobileStatus}\n  GitHub tag 发布 v0.5.4`);
    expect(readCodexInputState(snapshot.replace('Ask Codex to do anything', 'existing draft'), mobileCursor)).toBe('occupied');
    expect(readCodexInputState(snapshot.replace(`\n${mobileBorder}\n`, '\n'), mobileCursor)).toBe('unknown');
  });

  it.each([
    '  Context 20% used\n  unrelated text',
    `${mobileStatus}\n\n  GitHub tag 发布`,
    `${mobileStatus}\nGitHub tag 发布`,
    `${mobileStatus}\n  GitHub tag 发布\n${mobileBorder}`,
    `  ? for shortcuts\n  unrelated text`,
  ])('keeps ambiguous mobile footer rows from authorizing paste (case %#)', (footer) => {
    expect(readCodexInputState(mobileScreen(footer), mobileCursor)).not.toBe('empty');
  });

  it.each([
    '› Ask Codex to do anything',
    '› \x1b[2m[Image #1]\x1b[0m',
    '› \x1b[2m[Pasted Content 1234 chars]\x1b[0m',
    '› \x1b[2mAsk Codex to\n  do anything\x1b[0m',
    '› \n',
    '› \n\n  existing draft',
    `› \n${border}\n  existing draft`,
  ])('protects drafts in a bordered composer (case %#)', (composer) => {
    expect(readCodexInputState(borderedScreen(composer), start)).toBe('occupied');
  });

  it.each(['incomplete frame', border.slice(1)])('requires a matching lower border (case %#)', (lowerBorder) => {
    expect(readCodexInputState(borderedScreen('› ', lowerBorder), start)).toBe('unknown');
  });

  it('allows horizontal rules in legacy history and footers', () => {
    for (const content of [
      `out\n\n› \x1b[2mAsk Codex to do anything\x1b[0m\n\n${border}\n ? for shortcuts`,
      `out\n${border}\n› \n\n ? for shortcuts`,
    ]) expect(readCodexInputState(content, start)).toBe('empty');
  });

  it('requires positive footer and width evidence for framed input', () => {
    expect(readCodexInputState(`${border}\n› \n${border}\n existing draft\n status\n`, { ...start, y: 1 })).not.toBe('empty');
    expect(readCodexInputState(`${border}\n› \n${border}\n\n ? for shortcuts`, { ...start, y: 1 })).toBe('unknown');
    expect(readCodexInputState(borderedScreen('› '), { ...start, width: 81 })).toBe('unknown');
    expect(readCodexInputState(borderedScreen('› \n  draft', border.slice(1)), start)).toBe('occupied');
    expect(readCodexInputState(borderedScreen('› \x1b[2muser draft\x1b[0m'), start)).toBe('occupied');
    expect(readCodexInputState(borderedScreen('› ').trimEnd() + `\n${border.slice(1)}\n`, start)).toBe('empty');
  });

  it.each([
    `${border}\n  ? for shortcuts`,
    `\x1b[2m${border}\x1b[0m\n  Context 20% used`,
  ])('rejects a second possible lower border around footer-like draft text (case %#)', (draft) => {
    const content = `output\n${border}\n› \n${draft}\n${border}\n  Context 20% used\n  ? for shortcuts`;
    expect(readCodexInputState(content, start)).toBe('occupied');
  });

  it('protects a competing lower border even at the end of the pane', () => {
    expect(readCodexInputState(borderedScreen('› ').trimEnd() + `\n${border}\n`, start)).toBe('occupied');
  });

  it.each([
    ['heavy', '━'.repeat(16), '› ', '━'.repeat(16), 2],
    ['rounded', `╭${'─'.repeat(14)}╮`, `│ ›${' '.repeat(12)}│`, `╰${'─'.repeat(14)}╯`, 4],
    ['title', '── 输入区 ──────', '› ', '─'.repeat(16), 2],
    ['wrapped', '─'.repeat(16), '› \x1b[2mAsk Codex to\n  do anything\x1b[0m', '─'.repeat(16), 2],
  ] as const)('accepts a full width %s composer', (_name, top, input, bottom, x) => {
    expect(readCodexInputState(`${top}\n${input}\n${bottom}\n ? for shortcuts`, { x, y: 1, width: 16 })).toBe('empty');
  });

  it('does not interpret a cropped frame with a blank draft line as the legacy layout', () => {
    expect(readCodexInputState(`› \n\n  draft\n${border}\n  status`, { x: 2, y: 0 })).toBe('unknown');
  });

  it.each([
    '› 确定',
    '› \x1b[2muser draft\x1b[0m',
    '› \x1b[38;2;2;22;0m确定\x1b[0m',
    '› \x1b[2mplaceholder\x1b[22m确定',
    '› \x1b[2m[Image #1]\x1b[0m',
    '› \x1b[2m[Pasted Content 1234 chars]\x1b[0m',
    '› \n  second line',
    '[Image #1]\n› ',
  ])('rejects existing input even with the cursor moved to the start (case %#)', (composer) => {
    const cursor = { ...start, y: composer.startsWith('[Image') ? 3 : 2 };
    expect(readCodexInputState(screen(composer), cursor)).toBe('occupied');
  });

  it('rejects a cursor within a draft or on a continuation line', () => {
    expect(readCodexInputState(screen('› \x1b[2m确定\x1b[0m'), { x: 6, y: 2 })).toBe('occupied');
    expect(readCodexInputState(screen('› \n\n  draft'), { x: 7, y: 4 })).toBe('occupied');
  });

  it('rejects the PR #88 multiline draft with its cursor at the beginning', () => {
    expect(readCodexInputState('› \n\n  existing draft\n\n  GPT-6 · Full Access\n  ? for shortcuts', { x: 2, y: 0 })).toBe('occupied');
  });

  it.each([
    '› \n\n  existing draft',
    '› \n\n\n  existing draft',
    '› \n  \n  existing draft',
    '› \n\n  existing draft\n',
    '› \n\n  existing draft\n\n',
    '› \n\n  \x1b[2m[Image #1]\x1b[0m',
    '› \n\n  ? for shortcuts',
    '› \n\n',
  ])('rejects continuation rows before the footer (case %#)', (composer) => {
    expect(readCodexInputState(screen(composer) + '\n'.repeat(20), start)).toBe('occupied');
  });

  it.each([
    '  GPT-6 · Full Access\n  ? for shortcuts',
    '  custom model · project\n  Context 20% used\n  ? for shortcuts',
    '  gpt-5.5 high · ~/repo',
    '  100% context left',
    '  ? for shortcuts',
  ])('preserves empty composers with footer and trailing pane padding (case %#)', (footer) => {
    expect(readCodexInputState(`› \x1b[2mAsk Codex to do anything\x1b[0m\n\n${footer}\n\n\n`, { x: 2, y: 0 })).toBe('empty');
  });

  it('does not infer readiness from missing snapshots or modal/disabled screens', () => {
    expect(readCodexInputState(null, start)).toBe('unknown');
    expect(readCodexInputState(screen('› '), null)).toBe('unknown');
    expect(readCodexInputState(screen('› Input disabled.'), start)).toBe('unknown');
    expect(readCodexInputState(screen('› 1. Continue\n  2. Exit'), start)).toBe('unknown');
  });
});
