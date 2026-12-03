// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { beforeEach, afterEach, it, expect, vi } from 'vitest';
import ClaudeQuestionForm from '@/components/features/timeline/claude-question-form';
import type { ITimelineAskUserQuestion } from '@/types/timeline';

vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }));
vi.mock('@/hooks/use-tab-store', () => ({ default: () => 'workspace' }));
const request = vi.fn();
const openTerminal = vi.fn();
const entry: ITimelineAskUserQuestion = { type: 'ask-user-question', id: 'id', timestamp: 0, toolUseId: 'call',
  answerMode: 'claude-form', status: 'pending', questions: [
    { question: 'Colors?', header: '', multiSelect: true, options: ['Red', 'Blue'].map((label) => ({ label, description: '' })) },
    { question: 'Why?', header: '', kind: 'text', options: [], multiSelect: false },
  ] };
let root: Root;
let container: HTMLDivElement;
const render = (question: ITimelineAskUserQuestion) => act(async () => root.render(createElement(ClaudeQuestionForm, {
  key: question.id, entry: question, tabId: 'tab', agentSessionId: 'session', onOpenTerminal: openTerminal,
})));
const fill = async (element: HTMLTextAreaElement, value: string) => {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(element, value);
    element.dispatchEvent(new Event('input', { bubbles: true }));
  });
};

beforeEach(async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('fetch', request.mockReset().mockResolvedValue({ ok: true, status: 200 }));
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
  await render(entry);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it('accumulates choices and per-question text locally, preserves a failed draft, then commits once', async () => {
  const submit = container.querySelector<HTMLButtonElement>('button[type=submit]')!;
  const texts = container.querySelectorAll('textarea');
  expect(submit.disabled).toBe(true);
  for (const choice of container.querySelectorAll<HTMLInputElement>('input[type=checkbox]')) await act(async () => choice.click());
  await fill(texts[0], 'Green');
  await fill(texts[1], 'Prefer blue');
  await fill(texts[2], 'For contrast');
  expect(request).toHaveBeenCalledTimes(1);
  expect(submit.disabled).toBe(false);
  request.mockResolvedValueOnce({ ok: false, status: 500 });
  await act(async () => submit.click());
  expect(texts[2].value).toBe('For contrast');
  expect(submit.disabled).toBe(false);
  await act(async () => submit.click());
  expect(JSON.parse(request.mock.lastCall![1].body)).toEqual({ action: 'submit',
    rows: [{ answer: 'Red, Blue, Green', notes: 'Prefer blue' }, { answer: 'For contrast', notes: '' }] });
  expect(submit.disabled).toBe(true);
  expect(container.querySelector('[role=status]')?.textContent).toBe('timeline.replySent');
});

it('shows a legacy multi-question summary once outside the individual questions', async () => {
  await render({ ...entry, status: 'success', answer: 'Native answer' });
  expect(container.textContent?.match(/Native answer/g)).toHaveLength(1);
  for (const field of container.querySelectorAll('fieldset')) expect(field.textContent).not.toContain('Native answer');
});

it('offers the terminal for duplicate questions without connecting', async () => {
  request.mockClear();
  await render({ ...entry, id: 'duplicate', questions: [entry.questions[0], { ...entry.questions[0], header: 'Other' }] });
  expect(container.querySelector('button[type=submit]')).toBeNull();
  await act(async () => container.querySelector('button')!.click());
  expect(openTerminal).toHaveBeenCalled();
  expect(request).not.toHaveBeenCalled();
});

it('validates the aggregate length rather than just the custom text field', async () => {
  const submit = container.querySelector<HTMLButtonElement>('button[type=submit]')!;
  await act(async () => container.querySelector<HTMLInputElement>('input')!.click());
  await fill(container.querySelectorAll('textarea')[0], 'x'.repeat(16000));
  await fill(container.querySelectorAll('textarea')[2], 'ok');
  expect(container.querySelector('[role=alert]')?.textContent).toBe('timeline.answerTooLong');
  expect(submit.disabled).toBe(true);
  await fill(container.querySelectorAll('textarea')[0], 'x'.repeat(15995));
  expect(submit.disabled).toBe(false);
});

it('connects after the old retry window and accepts a zero step as any', async () => {
  vi.useFakeTimers();
  request.mockClear().mockResolvedValue({ ok: false, status: 409 });
  await render({ ...entry, id: 'late', questions: [{ ...entry.questions[1], kind: 'number', step: 0 }] });
  await act(async () => vi.advanceTimersByTimeAsync(65_000));
  expect(container.querySelector('button[type=submit]')).toBeNull();
  request.mockResolvedValue({ ok: true, status: 200 });
  await act(async () => vi.advanceTimersByTimeAsync(30_000));
  expect(container.querySelector('button[type=submit]')).not.toBeNull();
  expect(container.querySelector('input')?.step).toBe('any');
});

it('releases a stalled submission and preserves its draft for retry', async () => {
  await act(async () => container.querySelector<HTMLInputElement>('input')!.click());
  await fill(container.querySelectorAll('textarea')[2], 'resume');
  vi.useFakeTimers();
  request.mockImplementationOnce((_url, { signal }: RequestInit) => new Promise((_resolve, reject) =>
    signal?.addEventListener('abort', () => reject(new Error('timeout')), { once: true })));
  const submit = container.querySelector<HTMLButtonElement>('button[type=submit]')!;
  await act(async () => submit.click());
  expect(submit.disabled).toBe(true);
  await act(async () => vi.advanceTimersByTimeAsync(10_000));
  expect(submit.disabled).toBe(false);
  expect(container.querySelectorAll('textarea')[2].value).toBe('resume');
});

it('sends a discussion message before answering any question', async () => {
  const button = (label: string) => [...container.querySelectorAll('button')].find((element) => element.textContent === label)!;
  await act(async () => button('timeline.discussQuestions').click());
  await fill(container.querySelector<HTMLTextAreaElement>('textarea[aria-label="timeline.discussQuestions"]')!, 'Explain blue');
  await act(async () => button('mobile.send').click());
  expect(JSON.parse(request.mock.lastCall![1].body)).toEqual({ action: 'discuss', text: 'Explain blue' });
});
