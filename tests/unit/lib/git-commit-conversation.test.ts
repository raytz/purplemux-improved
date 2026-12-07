import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { claudeUser, claudeToolResult, createJsonlFixture } from '../../helpers/timeline-fixtures';

const mocks = vi.hoisted(() => ({ layout: vi.fn() }));
vi.mock('@/lib/layout-store', async (original) => ({
  ...await original<typeof import('@/lib/layout-store')>(), readLayoutFile: mocks.layout,
}));
let root: string;
let homeDir: string;
let getCommitConversation: typeof import('@/lib/git-commit-conversation').getCommitConversation;
let readCommitConversation: typeof import('@/lib/git-commit-conversation').readCommitConversation;
beforeAll(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'pmux-linked-home-'));
  const physicalHome = path.join(root, 'physical-home');
  homeDir = path.join(root, 'home');
  await fs.mkdir(physicalHome);
  await fs.symlink(physicalHome, homeDir, 'dir');
  await fs.mkdir(path.join(root, 'agent-data', 'projects'), { recursive: true });
  await fs.symlink(path.join(root, 'agent-data'), path.join(homeDir, '.claude'), 'dir');
  vi.spyOn(os, 'homedir').mockReturnValue(homeDir);
  ({ getCommitConversation, readCommitConversation } = await import('@/lib/git-commit-conversation'));
});
afterAll(async () => {
  vi.restoreAllMocks();
  await fs.rm(root, { recursive: true, force: true });
});
const fixture = createJsonlFixture();
const codexUser = (message: string) => ({ type: 'event_msg', payload: { type: 'user_message', message } });

describe('commit conversation evidence', () => {
  it('reads only human text from Claude, including text alongside an attachment', async () => {
    const file = await fixture([
      claudeUser('first'), claudeUser('<system-reminder>internal</system-reminder>'),
      claudeUser('<task-notification><task-id>1</task-id><summary>Monitor</summary><event>idle</event></task-notification>'),
      claudeUser('<task-notification><new-field>future</new-field></task-notification>'),
      { ...claudeUser('internal'), isSidechain: true }, { ...claudeUser('summary'), isCompactSummary: true },
      { ...claudeUser('metadata'), isMeta: true }, claudeToolResult('tool output'),
      { type: 'assistant', message: { role: 'assistant', content: 'assistant response' } },
      claudeUser([{ type: 'image', source: { data: 'attachment' } }, { type: 'text', text: 'second' }]),
    ]);
    expect(await readCommitConversation(file, false)).toBe('first\n\nsecond');
  });

  it('reads Codex user events once and ignores echoed input, context, tool and assistant events', async () => {
    const file = await fixture([
      codexUser('<environment_context>internal</environment_context>'), codexUser('first'),
      { type: 'response_item', payload: { type: 'message', role: 'user', content: 'first' } },
      { type: 'event_msg', payload: { type: 'agent_message', message: 'answer' } },
      { type: 'event_msg', payload: { type: 'exec_command_end', stdout: 'tool output' } },
      { type: 'event_msg', payload: { type: 'item_completed', item: { type: 'UserMessage',
        content: [{ type: 'text', text: 'second' }, { type: 'image', image_url: 'attachment' }] } } },
    ]);
    expect(await readCommitConversation(file, true)).toBe('first\n\nsecond');
  });

  it('keeps wrapped commands and arguments without sending local output', async () => {
    const file = await fixture([
      claudeUser('<command-name>/model</command-name>'),
      claudeUser('<command-message>model</command-message><command-name>/model</command-name><command-args>opus</command-args>'),
      claudeUser('<local-command-stdout>internal <command-name>/hidden</command-name></local-command-stdout>'),
    ]);
    expect(await readCommitConversation(file, false)).toBe('/model\n\n/model opus');
  });

  it('keeps every command name of a record that carries several commands', async () => {
    const file = await fixture([
      claudeUser(['<command-name>/model</command-name>', '<command-name>/compact</command-name><command-args>auto</command-args>']
        .map(text => ({ type: 'text', text }))),
    ]);
    expect(await readCommitConversation(file, false)).toBe('/model\n/compact auto');
  });

  it('keeps arguments local even when the same command occurs twice', async () => {
    const file = await fixture([claudeUser([
      { type: 'text', text: '<command-name>/model</command-name>' },
      { type: 'text', text: '<command-name>/model</command-name><command-args>opus</command-args>' },
    ])]);
    expect(await readCommitConversation(file, false)).toBe('/model\n/model opus');
  });

  it('preserves unmatched protocol tags while removing later complete tags', async () => {
    const prefix = '<system-reminder>'.repeat(500);
    const file = await fixture([claudeUser(`${prefix}<user-prompt-submit-hook>hook</user-prompt-submit-hook>request`)]);
    expect(await readCommitConversation(file, false)).toBe(`${prefix}request`);
  });

  it('retains split command arguments and strips a truncated result after user text', async () => {
    const file = await fixture([
      claudeUser(['<command-name>/model</command-name>', '<command-args>opus</command-args>', '<skill-format>true</skill-format>']
        .map(text => ({ type: 'text', text }))),
      claudeUser('请检查 <task-notification><result>partial'),
      claudeUser(['<command-name>/model</command-name>', '<command-args>opus</command-args>', 'next instruction']
        .map(text => ({ type: 'text', text }))),
    ]);
    expect(await readCommitConversation(file, false)).toBe('/model opus\n\n请检查\n\n/model opus\nnext instruction');
  });

  it('preserves all five recent messages when they fit and spends the rest on the earliest request', async () => {
    const recent = Array.from({ length: 5 }, (_, index) => `${index}${'x'.repeat(4500)}`);
    const file = await fixture(['first' + 'x'.repeat(25_000), 'middle', ...recent].map(codexUser));
    const text = await readCommitConversation(file, true);
    expect(text).toHaveLength(24_000);
    expect(text).toMatch(/^first/);
    expect(text).toContain(`…\n\n${recent.join('\n\n')}`);
    expect(text).not.toContain('middle');
  });

  it('reserves a snippet for every recent message, preserving short messages and surrogate pairs', async () => {
    const texts = ['early', 'A', 'B', 'C', 'D', 'E'].map((label) => label === 'B' ? 'B' : label + '😀'.repeat(30_000));
    const file = await fixture(texts.map(codexUser));
    const text = await readCommitConversation(file, true);
    expect(text.length).toBeLessThanOrEqual(24_000);
    expect(text.split('\n\n').map((part) => part.match(/^[a-z]+/i)?.[0])).toEqual(['early', 'A', 'B', 'C', 'D', 'E']);
    expect(text).toContain('\n\nB\n\n');
    expect(Buffer.from(text).toString()).toBe(text);
  });

  it('requires the exact tab and bound session before reading its messages', async () => {
    const file = path.join(homeDir, '.claude', 'projects', 'session.jsonl');
    await fs.writeFile(file, JSON.stringify(claudeUser('bound')));
    const session = 'pt-ws-example-pane-one-tab-first';
    const tab = { sessionName: session, panelType: 'claude-code', claudeSessionId: 'session', claudeJsonlPath: file };
    mocks.layout.mockResolvedValue({ root: { type: 'pane', tabs: [tab] } });
    expect(await getCommitConversation(session)).toBe('bound');
    expect(await getCommitConversation('pt-ws-example-pane-one-tab-other')).toBe('');
    mocks.layout.mockResolvedValue({ root: { type: 'pane', tabs: [{ ...tab, claudeSessionId: 'different' }] } });
    expect(await getCommitConversation(session)).toBe('');
  });

  it('accepts a Codex transcript below a linked home and rejects a link outside its provider root', async () => {
    const id = '018fdbfc-18ab-7abc-8abc-123456789abc';
    const sessions = path.join(homeDir, '.codex', 'sessions');
    await fs.mkdir(sessions, { recursive: true });
    const file = path.join(sessions, `rollout-${id}.jsonl`);
    await fs.writeFile(file, JSON.stringify(codexUser('codex request')));
    const sessionName = 'pt-ws-example-pane-one-tab-codex';
    const tab = { sessionName, panelType: 'codex-cli', agentState: { providerId: 'codex', sessionId: id, jsonlPath: file } };
    mocks.layout.mockResolvedValue({ root: { type: 'pane', tabs: [tab] } });
    expect(await getCommitConversation(sessionName)).toBe('codex request');
    const sibling = path.join(homeDir, '.codex', 'sessions-other');
    await fs.mkdir(sibling);
    const outside = path.join(sibling, path.basename(file));
    await fs.rename(file, outside);
    await fs.symlink(outside, file);
    expect(await getCommitConversation(sessionName)).toBe('');
  });
});
