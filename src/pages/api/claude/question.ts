import type { NextApiRequest, NextApiResponse } from 'next';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { verifyCliToken } from '@/lib/cli-token';
import { findTab } from '@/lib/cli-utils';
import { getStatusManager } from '@/lib/status-manager';
import { matchQuestionCall, questionHookSchema, questionKey, replyToQuestion, waitForQuestionReply } from '@/lib/claude-question-bridge';
import { readClaudeRuntimeSnapshot } from '@/lib/providers/claude/runtime-snapshot';
import { canAnswerQuestions } from '@/lib/claude-question-fields';

const handler = async (req: NextApiRequest, res: NextApiResponse) => {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).end();
  }
  res.setHeader('Cache-Control', 'no-store');
  if (req.query.hook === '1') {
    if (!verifyCliToken(req)) return res.status(403).end();
    const session = req.headers['x-pmux-session'];
    const parsed = questionHookSchema.safeParse(req.body);
    if (typeof session !== 'string' || !session || !parsed.success) return res.json({});
    const { session_id, tool_use_id, tool_input, transcript_path } = parsed.data;
    if (path.basename(transcript_path) !== `${session_id}.jsonl` || !canAnswerQuestions(tool_input.questions)) return res.json({});
    const controller = new AbortController();
    res.once('close', () => controller.abort());
    let callId = tool_use_id;
    const deadline = Date.now() + 12_000;
    while (!callId && !controller.signal.aborted && Date.now() < deadline) {
      const snapshot = await readClaudeRuntimeSnapshot(transcript_path, { force: true });
      callId = matchQuestionCall(tool_input, snapshot.pendingUserQuestions ?? []);
      if (!callId) await delay(500);
    }
    if (controller.signal.aborted) return;
    if (!callId) return res.json({});
    const output = await waitForQuestionReply(questionKey(session, session_id, callId), tool_input, controller.signal);
    if (!res.destroyed) res.json(output);
    return;
  }
  const { workspaceId, tabId, agentSessionId, toolUseId } = req.query;
  if (typeof workspaceId !== 'string' || typeof tabId !== 'string' ||
      typeof agentSessionId !== 'string' || typeof toolUseId !== 'string') return res.status(400).end();
  const found = await findTab(workspaceId, tabId);
  const status = getStatusManager().getAllForClient()[tabId];
  if (!found || status?.agentSessionId !== agentSessionId || status.workspaceId !== workspaceId) return res.status(409).end();
  return res.status(replyToQuestion(questionKey(found.tab.sessionName, agentSessionId, toolUseId), req.body)).end();
};

export default handler;
