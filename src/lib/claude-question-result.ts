import type { IClaudeQuestionResult, ITimelineAskUserQuestion, ITimelineToolResult } from '@/types/timeline';

const isRecord = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value);

export const readClaudeQuestionResult = (raw: unknown): IClaudeQuestionResult | undefined => {
  if (!isRecord(raw) || !(isRecord(raw.answers) || (Array.isArray(raw.questions) && typeof raw.response === 'string'))) return;
  const answers = Object.fromEntries(Object.entries(isRecord(raw.answers) ? raw.answers : {}).flatMap(([key, value]) => {
    if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') return [[key, String(value)]];
    return Array.isArray(value) && value.every((part) => typeof part === 'string') ? [[key, value.join(', ')]] : [];
  }));
  const notes = Object.fromEntries(Object.entries(isRecord(raw.annotations) ? raw.annotations : {}).flatMap(([key, value]) =>
    isRecord(value) && typeof value.notes === 'string' ? [[key, value.notes]] : []));
  return { answers, notes, ...(typeof raw.response === 'string' && { response: raw.response }) };
};

export const applyQuestionResult = (question: ITimelineAskUserQuestion, result: ITimelineToolResult): ITimelineAskUserQuestion =>
  ({ ...question, status: result.isError ? 'error' : 'success', answer: (result.isError ? result.summary.slice(0, 500) : result.summary) || undefined,
    ...(result.questionResult && { questionResult: result.questionResult }) });
