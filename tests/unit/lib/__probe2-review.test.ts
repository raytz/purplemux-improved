import { describe, expect, it } from 'vitest';
import { readCodexInputState } from '@/lib/codex-input-state';

const rule = '─'.repeat(161);
const cursor = { x: 2, y: 2, width: 161 };
const framed = (input: string, below: string[]) =>
  `output\n${rule}\n${input}\n${rule}\n${below.join('\n')}`;

describe('probe2', () => {
  it('suffix and legacy cases', async () => {
    const fs = await import('node:fs');
    const lines: string[] = [];
    const show = (name: string, content: string, cur = cursor, title = '') =>
      lines.push(`${readCodexInputState(content, cur, title).padEnd(8)} | ${name}`);

    show('row ending " · Context 43% left"', framed('› \x1b[2mAsk Codex to do anything\x1b[0m', ['  tokens: 1.2M · Context 43% left', '  ? for shortcuts']));
    show('row ending " · Context 43% left" (no shortcuts row)', framed('› \x1b[2mAsk Codex to do anything\x1b[0m', ['  tokens: 1.2M · Context 43% left']));
    show('Context 43% left-wing', framed('› \x1b[2mAsk Codex to do anything\x1b[0m', ['  Context 43% left-wing policy', '  ? for shortcuts']));
    show('single left-row, cropped frame (no lower border)', 'out\n─'.replace('─', '─'.repeat(20)) + `\n› \x1b[2mAsk Codex to do anything\x1b[0m\n\n  Context 43% left in this session\n`);
    show('single used-row, cropped frame (pre-diff behavior ref)', `out\n${'─'.repeat(20)}\n› \x1b[2mAsk Codex to do anything\x1b[0m\n\n  Context 43% used in this session\n`);
    const legacyCursor = { x: 2, y: 2, width: 161 };
    show('cropped frame cursor ref', `out\n${'─'.repeat(20)}\n› \x1b[2mAsk Codex to do anything\x1b[0m\n\n  GPT-6 · Full Access\n  ? for shortcuts\n`, legacyCursor);

    // Angle A scenario: 50-col framed screen, wrapped status rows, row1 starts with the new token
    const b50 = '─'.repeat(50);
    const narrow = `output\n${b50}\n› \x1b[2mAsk Codex to do anything\x1b[0m\n${b50}\n  GPT-6.1 · Context 12% used · main ·\n  Context 43% left · 创建新的项目\n  ← for agents · ? for shortcuts`;
    show('A: wrapped rows, MISMATCHED title (post-diff)', narrow, { x: 2, y: 2, width: 50 }, '完全无关的标题');
    show('A2: wrapped rows, MATCHING title', narrow, { x: 2, y: 2, width: 50 }, '创建新的项目');
    // realistic variant: row0 ends with Full Access · (passes footerText standalone), row1 starts with the token
    const narrow2 = `output\n${b50}\n› \x1b[2mAsk Codex to do anything\x1b[0m\n${b50}\n  GPT-6.2 · Codex xhigh · Full Access ·\n  Context 43% left · feature-branch\n  ← for agents · ? for shortcuts`;
    show('A3: Full Access row0 + left row1, MISMATCHED title', narrow2, { x: 2, y: 2, width: 50 }, '完全无关的标题');
    show('A4: same but row1 = used token (pre-diff equivalent)', narrow2.replace('Context 43% left', 'Context 43% used'), { x: 2, y: 2, width: 50 }, '完全无关的标题');
    fs.writeFileSync('/tmp/pmux-review-probe/out2.txt', lines.join('\n'));
    expect(true).toBe(true);
  });
});
