import { z } from 'zod';
import { createHash } from 'node:crypto';
import { canAnswerQuestions, questionField, questionRow } from '@/lib/claude-question-fields';
import type { IPendingUserQuestion } from '@/types/status';

const replySchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('submit'), rows: z.array(questionRow).min(1).max(4) }),
  z.object({ action: z.literal('discuss'), text: questionField.min(1) }),
  z.object({ action: z.literal('terminal') }),
]);

const inputSchema = z.object({
  questions: z.array(z.object({ question: z.string().min(1) }).passthrough()).min(1).max(4),
}).passthrough();

export const questionHookSchema = z.object({
  hook_event_name: z.literal('PermissionRequest'),
  tool_name: z.literal('AskUserQuestion'),
  session_id: z.string().min(1),
  tool_use_id: z.string().min(1).optional(),
  transcript_path: z.string().min(1),
  tool_input: inputSchema,
});

type TInput = z.infer<typeof inputSchema>;
interface IPendingQuestion {
  input: TInput;
  finish: (output: object) => void;
}

const state = globalThis as typeof globalThis & {
  __ptClaudeQuestions?: Map<string, IPendingQuestion>;
  __ptClaudeQuestionReceipts?: Map<string, { digest: string; expires: number }>;
};
const pending = state.__ptClaudeQuestions ??= new Map<string, IPendingQuestion>();
const receipts = state.__ptClaudeQuestionReceipts ??= new Map<string, { digest: string; expires: number }>();
export const questionKey = (session: string, agentSessionId: string, toolUseId: string) =>
  JSON.stringify([session, agentSessionId, toolUseId]);

export const matchQuestionCall = (input: TInput, calls: IPendingUserQuestion[], toolUseId?: string) => {
  const title = input.questions.map(({ question }) => question).join('\n');
  const matches = calls.filter((call) => call.question === title && (!toolUseId || call.id === toolUseId));
  return matches.length === 1 ? matches[0].id : undefined;
};

export const waitForQuestionReply = (key: string, input: TInput, signal: AbortSignal): Promise<object> => {
  if (!canAnswerQuestions(input.questions) || pending.has(key) || signal.aborted ||
      (receipts.get(key)?.expires ?? 0) > Date.now()) return Promise.resolve({});
  return new Promise((resolve) => {
    const release = () => finish({});
    const finish = (output: object) => {
      clearTimeout(timer);
      pending.delete(key);
      signal.removeEventListener('abort', release);
      resolve(output);
    };
    const timer = setTimeout(release, 30 * 60_000);
    pending.set(key, { input, finish });
    signal.addEventListener('abort', release, { once: true });
  });
};

export const replyToQuestion = (key: string, body: unknown): number => {
  const question = pending.get(key);
  if (typeof body === 'object' && body && 'action' in body && body.action === 'connect') {
    return question ? 200 : 409;
  }
  const parsed = replySchema.safeParse(body);
  if (!parsed.success) return 400;
  const reply = parsed.data;
  const digest = createHash('sha256').update(JSON.stringify(reply)).digest('hex');
  const receipt = receipts.get(key);
  if (receipt && receipt.expires > Date.now()) return receipt.digest === digest ? 200 : 409;
  if (!question) return 409;
  if (reply.action === 'terminal') {
    question.finish({});
    return 200;
  }
  const accept = (output: object) => {
    if (receipts.size >= 256) receipts.delete(receipts.keys().next().value!);
    receipts.set(key, { digest, expires: Date.now() + 5 * 60_000 });
    question.finish(output);
    return 200;
  };
  if (reply.action === 'discuss') {
    return accept({ hookSpecificOutput: { hookEventName: 'PermissionRequest',
      decision: { behavior: 'deny', message: `The user wants to discuss these questions first:\n${reply.text}` } } });
  }
  const keys = question.input.questions.map((item) => item.question);
  if (reply.rows.length !== keys.length) return 400;
  const answers = Object.fromEntries(keys.map((key, index) => [key, reply.rows[index].answer]));
  const annotations = Object.fromEntries(keys.flatMap((key, index) => reply.rows[index].notes
    ? [[key, { notes: reply.rows[index].notes }]] : []));
  return accept({ hookSpecificOutput: { hookEventName: 'PermissionRequest', decision: { behavior: 'allow',
    updatedInput: { ...question.input, answers, annotations } } } });
};
