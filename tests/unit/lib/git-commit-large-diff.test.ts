import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ agent: vi.fn(), config: vi.fn() }));
vi.mock('@/lib/agent-text', async (original) => ({ ...await original<typeof import('@/lib/agent-text')>(), callAgentText: mocks.agent }));
vi.mock('@/lib/config-store', () => ({ getConfig: mocks.config }));

import { generateCommitMessage } from '@/lib/git-commit';
import { readGitDiffEvidence } from '@/lib/git-diff-evidence';

let directory: string;
const git = (...args: string[]): Promise<string> => new Promise((resolve, reject) => {
  const child = execFile('git', ['-C', directory, ...args], { maxBuffer: 16 * 1024 * 1024 }, (error, stdout) => {
    if (error) reject(error);
    else resolve(stdout);
  });
  child.stdin?.end();
});

beforeEach(async () => {
  vi.resetAllMocks();
  mocks.config.mockResolvedValue({});
  mocks.agent.mockResolvedValue(JSON.stringify({ title: 'test', body: '' }));
  directory = await fs.mkdtemp(path.join(os.tmpdir(), 'pmux-large-commit-diff-'));
  await git('init');
});

afterEach(async () => { await fs.rm(directory, { recursive: true, force: true }); });

describe('bounded commit diff evidence', () => {
  it('keeps a small multibyte diff identical and leaves the real index untouched', async () => {
    await fs.writeFile(path.join(directory, 'small.txt'), 'staged content\n');
    await git('add', '--', 'small.txt');
    const indexBefore = await fs.readFile(path.join(directory, '.git', 'index'));
    await fs.writeFile(path.join(directory, 'small.txt'), '中文与 emoji 😀\n');
    const before = await git('status', '--porcelain=v1', '-z');
    const reader = vi.fn().mockResolvedValue('session text');
    const result = await generateCommitMessage(directory, 'zh-CN', reader);
    const emptyTree = (await git('mktree')).trim();
    const expected = await git('diff', '--no-ext-diff', '--no-textconv', '--no-color', '--unified=3', emptyTree, result.snapshot.tree, '--');
    const evidence = JSON.parse(mocks.agent.mock.calls[0][1]);

    expect(evidence.diff).toBe(expected);
    expect(reader).not.toHaveBeenCalled();
    expect(evidence.truncated).toBe(false);
    expect(result.truncated).toBe(false);
    expect(await git('status', '--porcelain=v1', '-z')).toBe(before);
    expect(await fs.readFile(path.join(directory, '.git', 'index'))).toEqual(indexBefore);
    expect(await git('show', ':small.txt')).toBe('staged content\n');
  });

  it('generates from more than 8 MiB of changes and more than 200 files', async () => {
    await fs.writeFile(path.join(directory, '000-large.txt'), `${'a'.repeat(65_530)}😀${'z'.repeat(9 * 1024 * 1024)}\n`);
    await Promise.all(Array.from({ length: 205 }, (_, index) =>
      fs.writeFile(path.join(directory, `file-${String(index).padStart(3, '0')}.txt`), 'change\n')));
    const before = await git('status', '--porcelain=v1', '-z');
    const result = await generateCommitMessage(directory, 'en');
    const evidence = JSON.parse(mocks.agent.mock.calls[0][1]);
    const emptyTree = (await git('mktree')).trim();
    const previousRead = new Promise<void>((resolve, reject) => {
      execFile('git', ['-C', directory, 'diff', '--no-ext-diff', '--no-textconv', '--no-color', '--unified=3', emptyTree, result.snapshot.tree, '--'],
        { maxBuffer: 8 * 1024 * 1024 }, (error) => error ? reject(error) : resolve());
    });
    await expect(previousRead).rejects.toMatchObject({ code: 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER' });

    expect(result.files).toHaveLength(206);
    expect(result.truncated).toBe(true);
    expect(evidence.files).toHaveLength(200);
    expect(evidence.diff).toHaveLength(60_000);
    expect(evidence.diff).toContain('000-large.txt');
    expect(evidence.truncated).toBe(true);
    expect(await git('status', '--porcelain=v1', '-z')).toBe(before);
    await expect(fs.stat(path.join(directory, '.git', 'index'))).rejects.toMatchObject({ code: 'ENOENT' });
  }, 30_000);

  it('marks evidence truncated when only the file count exceeds the limit', async () => {
    await Promise.all(Array.from({ length: 201 }, (_, index) =>
      fs.writeFile(path.join(directory, `file-${String(index).padStart(3, '0')}.txt`), 'x\n')));
    const result = await generateCommitMessage(directory, 'en');
    const evidence = JSON.parse(mocks.agent.mock.calls[0][1]);
    expect(result.files).toHaveLength(201);
    expect(evidence.files).toHaveLength(200);
    expect(evidence.diff.length).toBeLessThan(60_000);
    expect(evidence.truncated).toBe(true);
    expect(result.truncated).toBe(true);
  }, 30_000);

  it.each([1, 201])('summarizes only session text when changes to %i file(s) exceed a threshold', async (count) => {
    await Promise.all(Array.from({ length: count }, (_, index) =>
      fs.writeFile(path.join(directory, `file-${index}`), count === 1 ? 'x'.repeat(60_000) : 'x')));
    const reader = vi.fn().mockResolvedValue('修复提交信息生成');
    const result = await generateCommitMessage(directory, 'zh-CN', reader);
    expect(reader).toHaveBeenCalledTimes(1);
    expect(result.files).toHaveLength(count);
    expect(result.truncated).toBe(true);
    expect(mocks.agent).toHaveBeenCalledWith('claude', '修复提交信息生成', expect.stringContaining('describe intent'), { textOnly: true });
  });

  it('uses the complete diff at exactly both limits', async () => {
    await Promise.all(Array.from({ length: 200 }, (_, index) =>
      fs.writeFile(path.join(directory, `file-${index}`), 'x\n')));
    const reader = vi.fn().mockResolvedValue('session text');
    await generateCommitMessage(directory, 'en', reader);
    const length = JSON.parse(mocks.agent.mock.calls[0][1]).diff.length;
    await fs.writeFile(path.join(directory, 'file-0'), `${'x'.repeat(60_000 - length + 1)}\n`);
    const result = await generateCommitMessage(directory, 'en', reader);
    expect(result.files).toHaveLength(200);
    expect(JSON.parse(mocks.agent.mock.calls[1][1]).diff).toHaveLength(60_000);
    expect(result.truncated).toBe(false);
    expect(reader).not.toHaveBeenCalled();
  });

  it('keeps the UTF-8 prefix across reads and reports Git failures', async () => {
    await fs.writeFile(path.join(directory, 'unicode.txt'), `${'😀汉'.repeat(25_000)}\n`);
    const result = await generateCommitMessage(directory, 'en', vi.fn().mockRejectedValue(new Error('unavailable')));
    const emptyTree = (await git('mktree')).trim();
    const expected = await git('diff', '--no-ext-diff', '--no-textconv', '--no-color', '--unified=3', emptyTree, result.snapshot.tree, '--');
    const evidence = JSON.parse(mocks.agent.mock.calls[0][1]);

    expect(evidence.diff).toBe(expected.slice(0, 60_000).replace(/[\uD800-\uDBFF]$/, ''));
    expect(evidence.truncated).toBe(true);
    await expect(readGitDiffEvidence(directory, 'not-a-valid-tree', result.snapshot.tree)).rejects.toThrow('git diff failed');
  });

  it('drops only the emoji split by the diff evidence limit', async () => {
    const file = path.join(directory, 'emoji.txt');
    await fs.writeFile(file, '😀\n');
    await generateCommitMessage(directory, 'en');
    const start = JSON.parse(mocks.agent.mock.calls[0][1]).diff.indexOf('😀');
    expect(start).toBeGreaterThan(0);
    await fs.writeFile(file, `${'x'.repeat(59_999 - start)}😀\n`);
    await generateCommitMessage(directory, 'en');
    const evidence = JSON.parse(mocks.agent.mock.calls[1][1]);
    expect(evidence.truncated).toBe(true);
    expect(evidence.diff).toHaveLength(59_999);
    expect(evidence.diff.endsWith('x')).toBe(true);
  });
});
