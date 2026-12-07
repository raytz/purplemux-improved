// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';
import TaskNotificationItem from '@/components/features/timeline/task-notification-item';

vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }));

it('shows the event inline and keeps completion results expandable', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const container = document.createElement('div');
  const root = createRoot(container);
  const base = { id: 'entry', type: 'task-notification' as const, taskId: 'worker', timestamp: 1, summary: 'Summary' };
  try {
    await act(() => root.render(createElement(TaskNotificationItem, { entry: { ...base, event: 'idle\nready' } })));
    expect(container.textContent).toContain('Summary');
    expect(container.textContent).toContain('idle\nready');
    expect(container.querySelector('.lucide-info')).toBeTruthy();
    expect(container.querySelector('button, .text-negative, .text-positive')).toBeNull();
    await act(() => root.render(createElement(TaskNotificationItem, { entry: { ...base, status: 'completed', result: 'Details' } })));
    const button = container.querySelector('button')!;
    expect(button.getAttribute('aria-expanded')).toBe('false');
    await act(() => button.click());
    expect(button.getAttribute('aria-expanded')).toBe('true');
    expect(container.querySelector('pre')?.textContent).toBe('Details');
    expect(container.querySelector('.text-positive')).toBeTruthy();
    await act(() => button.click());
    expect(container.querySelector('pre')).toBeNull();
  } finally {
    await act(() => root.unmount());
  }
});

afterEach(() => vi.unstubAllGlobals());
