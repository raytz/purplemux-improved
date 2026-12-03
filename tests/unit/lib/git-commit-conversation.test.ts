import { describe, expect, it, vi } from 'vitest';
import { claudeUser, claudeToolResult, createJsonlFixture } from '../../helpers/timeline-fixtures';
import { getCommitConversation, readCommitConversation } from '@/lib/git-commit-conversation';

const mocks = vi.hoisted(() => ({ layout: vi.fn() }));
vi.mock('@/lib/layout-store', async (original) => ({
  ...await original<typeof import('@/lib/layout-store')>(), readLayoutFile: mocks.layout,
}));
vi.mock('@/lib/path-validation', () => ({ isAllowedJsonlPath: () => true, isCodexJsonlPath: () => false }));
const fixture = createJsonlFixture();
const codexUser = (message: string) => ({ type: 'event_msg', payload: { type: 'user_message', message } });

describe('commit conversation evidence', () => {
  it('reads only human text from Claude, including text alongside an attachment', async () => {
    const file = await fixture([
      claudeUser('first'), claudeUser('<system-reminder>internal</system-reminder>'),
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
    const file = await fixture([claudeUser('bound')]);
    const session = 'pt-ws-example-pane-one-tab-first';
    const tab = { sessionName: session, panelType: 'claude-code', claudeSessionId: 'session', claudeJsonlPath: file };
    mocks.layout.mockResolvedValue({ root: { type: 'pane', tabs: [tab] } });
    expect(await getCommitConversation(session)).toBe('bound');
    expect(await getCommitConversation('pt-ws-example-pane-one-tab-other')).toBe('');
    mocks.layout.mockResolvedValue({ root: { type: 'pane', tabs: [{ ...tab, claudeSessionId: 'different' }] } });
    expect(await getCommitConversation(session)).toBe('');
  });
});
