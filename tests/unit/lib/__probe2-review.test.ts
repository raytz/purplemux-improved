import { describe, expect, it } from 'vitest';
import { readCodexInputState } from '@/lib/codex-input-state';

const rule = '─'.repeat(161);
const cursor = { x: 2, y: 2, width: 161 };
const input = '› \x1b[2mAsk Codex to do anything\x1b[0m';
const framed = (footer: string) => `output\n${rule}\n${input}\n${rule}\n${footer}\n  ? for shortcuts`;

describe('Codex footer and frame safety', () => {
  it.each([
    ['  tokens: 1.2M · Context 43% left', 'empty'],
    ['  Context 43% left', 'empty'],
    ['  Context 43% left-wing policy', 'unknown'],
    ['  Context 43% left-wing · Full Access', 'unknown'],
    ['  Context 43% left in this session', 'unknown'],
  ] as const)('classifies footer %s', (footer, expected) => {
    expect(readCodexInputState(framed(footer), cursor)).toBe(expected);
  });

  it.each(['Context 43% left', 'Context 43% used'])('rejects a cropped legacy-like frame with %s', (status) => {
    const content = `output\n${'─'.repeat(20)}\n${input}\n\n  ${status}\n`;
    expect(readCodexInputState(content, cursor)).toBe('unknown');
  });

  it('keeps the full-width legacy layout available', () => {
    expect(readCodexInputState(`output\n${rule}\n${input}\n\n  ? for shortcuts`, cursor)).toBe('empty');
  });

  it('requires the pane title to verify a status row carrying a title', () => {
    const narrow = '─'.repeat(50);
    const content = `output\n${narrow}\n${input}\n${narrow}\n  GPT-6.1 · Context 12% used · main ·\n  Context 43% left · 创建新的项目\n  ← for agents · ? for shortcuts`;
    const narrowCursor = { x: 2, y: 2, width: 50 };
    expect(readCodexInputState(content, narrowCursor, '完全无关的标题')).toBe('unknown');
    expect(readCodexInputState(content, narrowCursor, '创建新的项目')).toBe('empty');
  });
});
