import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { matchQuestionCall, questionHookSchema, questionKey, replyToQuestion, waitForQuestionReply } from '@/lib/claude-question-bridge';
import { parseJsonlContent } from '@/lib/session-parser';
import { claudeToolCall, claudeToolResult, jsonl } from '../../helpers/timeline-fixtures';

const input = { title: 'Preferences', questions: [{ question: 'Colors?' }, { question: 'Why?', kind: 'text' }] };
let key: string;
let lifetime: AbortController;
beforeEach(() => {
  key = questionKey('terminal', 'session', randomUUID());
  lifetime = new AbortController();
});
afterEach(() => lifetime.abort());
const start = () => waitForQuestionReply(key, input, lifetime.signal);

describe('Claude question replies', () => {
  it('binds a permission hook without a call ID only to an unambiguous pending group', () => {
    expect(questionHookSchema.safeParse({ hook_event_name: 'PermissionRequest', tool_name: 'AskUserQuestion',
      tool_input: input, agent_id: 'named-agent', session_id: 'session', transcript_path: '/tmp/session.jsonl' }).success).toBe(true);
    const call = { id: 'first', question: 'Colors?\nWhy?' };
    expect(matchQuestionCall(input, [call])).toBe('first');
    expect(matchQuestionCall(input, [call, { ...call, id: 'second' }])).toBeUndefined();
    expect(matchQuestionCall(input, [call], 'second')).toBeUndefined();
  });

  it('requires every row, accepts exactly once and preserves original input and notes', async () => {
    const output = start();
    expect(replyToQuestion(key, { action: 'submit', rows: [{ answer: 'Red', notes: '' }] })).toBe(400);
    expect(replyToQuestion(questionKey('terminal', 'other', 'call'), { action: 'connect' })).toBe(409);
    const submission = { action: 'submit', rows: [
      { answer: 'Red, Blue', notes: ' Keep blue ' }, { answer: 'My reason', notes: '' },
    ] };
    expect(replyToQuestion(key, submission)).toBe(200);
    expect(await output).toEqual({ hookSpecificOutput: { hookEventName: 'PermissionRequest', decision: {
      behavior: 'allow', updatedInput: { ...input, answers: { 'Colors?': 'Red, Blue', 'Why?': 'My reason' },
        annotations: { 'Colors?': { notes: 'Keep blue' } } },
    } } });
    expect(replyToQuestion(key, { action: 'connect' })).toBe(409);
    expect(replyToQuestion(key, submission)).toBe(200);
    expect(replyToQuestion(key, { action: 'discuss', text: 'Another answer' })).toBe(409);
  });

  it('discusses an incomplete questionnaire', async () => {
    const chat = start();
    expect(replyToQuestion(key, { action: 'discuss', text: ' ' })).toBe(400);
    expect(replyToQuestion(key, { action: 'discuss', text: 'Why these options?' })).toBe(200);
    expect(await chat).toMatchObject({ hookSpecificOutput: { decision: { behavior: 'deny', message: expect.stringContaining('Why these options?') } } });
  });

  it('releases cancelled or native-terminal requests', async () => {
    const terminal = start();
    expect(replyToQuestion(key, { action: 'terminal' })).toBe(200);
    expect(await terminal).toEqual({});
    const closed = start();
    lifetime.abort();
    expect(await closed).toEqual({});
    expect(replyToQuestion(key, { action: 'terminal' })).toBe(409);
  });

  it.each([['Priority?', 'Priority?'], [' ', 'Second?']])('releases malformed question groups immediately', async (...titles) => {
    expect(await waitForQuestionReply(key, { questions: titles.map((question) => ({ question })) }, lifetime.signal)).toEqual({});
    expect(replyToQuestion(key, { action: 'connect' })).toBe(409);
  });

  it('keeps a large raw error out of the answer card', () => {
    const entries = parseJsonlContent(jsonl([claudeToolCall('AskUserQuestion', input), claudeToolResult('x'.repeat(64000), true)]));
    expect(entries[0]).toMatchObject({ status: 'error', answer: 'error' });
    expect(entries[1]).toMatchObject({ output: 'x'.repeat(64000) });
  });
  it('replays options, answers and notes by question even when result keys arrive in reverse order', () => {
    const questions = [{ question: 'Colors?', multiSelect: true, options: [{ label: 'Red', preview: 'Sample' }] },
      { question: 'Size?', kind: 'number', min: 0, max: 5, defaultValue: 0, unit: 'px' }];
    const result = { ...claudeToolResult('result'), toolUseResult: {
      answers: { 'Size?': 0, 'Colors?': ['Red', 'Blue'] }, annotations: { 'Colors?': { notes: 'More red' } },
    } };
    expect(parseJsonlContent(jsonl([claudeToolCall('AskUserQuestion', { questions }), result]))[0]).toMatchObject({
      answerMode: 'claude-form', status: 'success', questions,
      questionResult: { answers: { 'Colors?': 'Red, Blue', 'Size?': '0' }, notes: { 'Colors?': 'More red' } },
    });
  });
});
