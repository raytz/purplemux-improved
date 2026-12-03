import type { NextApiRequest, NextApiResponse } from 'next';
import { beforeEach, expect, it, vi } from 'vitest';
import handler from '@/pages/api/claude/question';

const mocks = vi.hoisted(() => ({ snapshot: vi.fn(), wait: vi.fn(), reply: vi.fn() }));
vi.mock('node:timers/promises', () => ({ setTimeout: async () => {} }));
vi.mock('@/lib/cli-token', () => ({ verifyCliToken: () => true }));
vi.mock('@/lib/cli-utils', () => ({ findTab: async () => ({ tab: { sessionName: 'terminal' } }) }));
vi.mock('@/lib/status-manager', () => ({ getStatusManager: () => ({
  getAllForClient: () => ({ tab: { agentSessionId: 'session', workspaceId: 'workspace' } }),
}) }));
vi.mock('@/lib/providers/claude/runtime-snapshot', () => ({ readClaudeRuntimeSnapshot: mocks.snapshot }));
vi.mock('@/lib/claude-question-bridge', async (original) => ({
  ...await original<typeof import('@/lib/claude-question-bridge')>(),
  waitForQuestionReply: mocks.wait, replyToQuestion: mocks.reply,
}));

const input = { questions: [{ question: 'Priority?' }] };
const hook = { hook_event_name: 'PermissionRequest', tool_name: 'AskUserQuestion', session_id: 'session',
  agent_id: 'named-agent', transcript_path: '/project/session.jsonl', tool_input: input };
const request = async (body: object, query: object = { hook: '1' }) => {
  const req = { method: 'POST', body, headers: { 'x-pmux-session': 'terminal' }, query };
  const res = { json: vi.fn(), status: vi.fn().mockReturnThis(), end: vi.fn(), setHeader: vi.fn(), once: vi.fn() };
  await handler(req as unknown as NextApiRequest, res as unknown as NextApiResponse);
  return res;
};
beforeEach(() => { vi.resetAllMocks(); mocks.wait.mockResolvedValue({}); });

it('binds the explicit call ID of a root transcript without requiring a tail snapshot', async () => {
  await request({ ...hook, tool_use_id: 'call' });
  expect(mocks.snapshot).not.toHaveBeenCalled();
  expect(mocks.wait).toHaveBeenCalledWith(JSON.stringify(['terminal', 'session', 'call']), input, expect.any(AbortSignal));
});

it('forces a fresh bounded read until the complete question is visible', async () => {
  for (let index = 0; index < 6; index++) mocks.snapshot.mockResolvedValueOnce({ pendingUserQuestions: [] });
  mocks.snapshot.mockResolvedValueOnce({ pendingUserQuestions: [{ id: 'late', question: 'Priority?' }] });
  await request(hook);
  expect(mocks.snapshot).toHaveBeenCalledTimes(7);
  expect(mocks.snapshot).toHaveBeenLastCalledWith(hook.transcript_path, { force: true });
  expect(mocks.wait).toHaveBeenCalledWith(JSON.stringify(['terminal', 'session', 'late']), input, expect.any(AbortSignal));
});

it('keeps a subagent transcript and malformed root questions out of the parent form', async () => {
  await request({ ...hook, transcript_path: '/project/subagents/agent-id.jsonl', tool_use_id: 'call' });
  await request({ ...hook, tool_input: { questions: [...input.questions, ...input.questions] } });
  expect(mocks.snapshot).not.toHaveBeenCalled();
  expect(mocks.wait).not.toHaveBeenCalled();
});

it('rejects a stale session even for an otherwise successful replay', async () => {
  mocks.reply.mockReturnValue(200);
  const res = await request({ action: 'submit' }, { workspaceId: 'workspace', tabId: 'tab', agentSessionId: 'old', toolUseId: 'call' });
  expect(res.status).toHaveBeenCalledWith(409);
  expect(mocks.reply).not.toHaveBeenCalled();
});
