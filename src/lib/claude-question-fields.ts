import { z } from 'zod';

export const QUESTION_FIELD_LIMIT = 16_000;
export const questionField = z.string().trim().max(QUESTION_FIELD_LIMIT);
export const questionRow = z.object({ answer: questionField.min(1), notes: questionField });

export const canAnswerQuestions = (questions: { question: string }[]) => {
  const keys = questions.map(({ question }) => question);
  return keys.length > 0 && keys.length <= 4 && keys.every((key) => key.trim()) && new Set(keys).size === keys.length;
};
