import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { listClaudeChildren, listSessionChildren } from '@/lib/session-children';
import { parseSessionFile, readClaudeTurn, readEntriesBefore, parseIncremental, readTailEntries } from '@/lib/session-parser';
import { isClaudeRootTranscript } from '@/lib/path-validation';
import { listCodexSessions } from '@/lib/codex-session-list';

vi.mock('@/lib/codex-session-list', () => ({ listCodexSessions: vi.fn() }));
vi.mock('@/lib/workspace-store', () => ({ getWorkspaces: async () => ({
  sessionWorkflow: { deleted: ['codex:removed', 'claude:child'] },
}) }));
vi.mock('@/lib/hidden-sessions', async original => ({
  ...await original<typeof import('@/lib/hidden-sessions')>(),
  readHiddenSessions: async () => new Set(['codex:hidden']),
}));

describe('session children', () => {
  let project: string;
  let directory: string;
  beforeEach(async () => {
    project = await fs.mkdtemp(path.join(os.tmpdir(), 'subtask-drawer-'));
    directory = path.join(project, 'parent', 'subagents');
    await fs.mkdir(directory, { recursive: true });
  });
  afterEach(() => fs.rm(project, { recursive: true, force: true }));

  it('lists only regular agent transcripts inside the requested parent, with optional review metadata', async () => {
    await fs.writeFile(path.join(directory, 'agent-review.jsonl'), '');
    await fs.writeFile(path.join(directory, 'agent-review.meta.json'), JSON.stringify({ description: 'Review auth changes', finished: true }));
    await fs.writeFile(path.join(directory, 'agent-older.jsonl'), '');
    await fs.writeFile(path.join(directory, 'agent-older.meta.json'), '{');
    await fs.writeFile(path.join(directory, 'unrelated.jsonl'), '');
    await fs.symlink(path.join(directory, 'agent-review.jsonl'), path.join(directory, 'agent-link.jsonl'));
    expect(await listClaudeChildren(project, 'parent')).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: 'review', label: 'Review auth changes', finished: true }),
      expect.objectContaining({ id: 'older', label: 'older' }),
    ]));
    expect(await listClaudeChildren(project, 'parent')).toHaveLength(2);
    expect(await listClaudeChildren(project, 'other')).toEqual([]);
    await expect(listClaudeChildren(project, '../parent')).rejects.toThrow();
  });

  it('uses the bound Claude project and checks the transcript belongs to the parent', () => {
    const projectPath = path.join(os.homedir(), '.claude/projects/-actual-project');
    expect(isClaudeRootTranscript(path.join(projectPath, 'parent.jsonl'), 'parent')).toBe(true);
    expect(isClaudeRootTranscript(path.join(projectPath, 'other.jsonl'), 'parent')).toBe(false);
    expect(isClaudeRootTranscript(path.join(projectPath, 'subagents/parent.jsonl'), 'parent')).toBe(false);
  });

  it('finds workflow agents and keeps slash-prefixed child messages across all file readers', async () => {
    const nested = path.join(directory, 'workflows', 'wf-test');
    await fs.mkdir(nested, { recursive: true });
    const transcript = path.join(nested, 'agent-review.jsonl');
    await fs.writeFile(transcript, ['/review', 'second'].map(content =>
      JSON.stringify({ type: 'user', isSidechain: true, message: { content } })).join('\n') + '\n');
    expect(await listClaudeChildren(project, 'parent')).toMatchObject([{ jsonlPath: transcript }]);
    for (const entries of [
      (await parseSessionFile(transcript)).entries, (await readTailEntries(transcript, 3)).entries,
      (await parseIncremental(transcript, 0)).newEntries, (await readEntriesBefore(transcript, Number.MAX_SAFE_INTEGER, 3)).entries,
    ]) expect(entries).toMatchObject([{ text: '/review' }, { text: 'second' }]);
    expect((await readClaudeTurn(transcript)).entries).toMatchObject([{ text: 'second' }]);
  });

  it('reads sidechain review messages and tools from EOF and preserves older-page boundaries', async () => {
    const transcript = path.join(directory, 'agent-review.jsonl');
    const events = [
      { type: 'user', message: { content: 'Review the patch' } },
      { type: 'assistant', message: { content: [
        { type: 'text', text: 'Checking the diff' },
        { type: 'tool_use', id: 'read', name: 'Read', input: { file_path: 'file.ts' } },
      ] } },
      { type: 'assistant', message: { content: [{ type: 'text', text: 'Found a regression' }] } },
    ];
    await fs.writeFile(transcript, events.map(event => JSON.stringify({ ...event, isSidechain: true })).join('\n') + '\n');
    const latest = await readEntriesBefore(transcript, Number.MAX_SAFE_INTEGER, 2);
    expect(latest.entries.map(entry => entry.type)).toEqual(['assistant-message', 'tool-call', 'assistant-message']);
    expect(latest.hasMore).toBe(true);
    const older = await readEntriesBefore(transcript, latest.startByteOffset, 2);
    expect(older.entries.map(entry => entry.type)).toEqual(['user-message']);
    expect(older.hasMore).toBe(false);
  });

  it('limits Codex descendants to reachable visible sessions', async () => {
    const sessions = [
      ['child', 'root'], ['grandchild', 'child'], ['hidden', 'root'],
      ['invisible', 'hidden'], ['other', 'unrelated'], ['root', 'grandchild'], ['removed', 'root'], ['nested', 'removed'],
    ].map(([id, parentId], index) => ({
      sessionId: id, child: { parentId, label: id }, jsonlPath: `${id}.jsonl`, lastActivityAt: index,
      cwd: '/project', model: null, firstUserMessage: null, startedAt: 0, turnCount: 0, totalTokens: null,
    }));
    vi.mocked(listCodexSessions).mockResolvedValue({ sessions, scannedDirs: 1, scannedFiles: sessions.length });
    expect((await listSessionChildren('codex', '/project', 'root')).map(child => child.id)).toEqual(['grandchild', 'child']);
    expect(await listSessionChildren('codex', '/project', 'removed')).toEqual([]);
  });
});
