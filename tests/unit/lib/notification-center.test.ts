// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import NotificationCenter from '@/components/features/workspace/notification-center';
import useWorkspaceStore from '@/hooks/use-workspace-store';
import useTabStore from '@/hooks/use-tab-store';
import useTabMetadataStore from '@/hooks/use-tab-metadata-store';
import useWorkspaceLayoutStore from '@/hooks/use-workspace-layout-store';
import { navigateToSession } from '@/hooks/use-session-navigation';
import { navigateToTab } from '@/hooks/use-layout';
import { recordNotification, snapshotNotification } from '@/hooks/use-notification-history';
import * as history from '@public/notification-history.js';
import type { ITaskNotification } from '@/lib/task-notification';

vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }));
vi.mock('@/hooks/use-layout', () => ({ navigateToTab: vi.fn() }));
vi.mock('@/hooks/use-session-navigation', () => ({ navigateToSession: vi.fn() }));
vi.mock('@public/notification-history.js', () => ({
  read: vi.fn(), save: vi.fn().mockResolvedValue(undefined), channelName: 'notification-test',
}));

let root: Root;
let container: HTMLDivElement;
let entry: ITaskNotification;
beforeEach(async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.clearAllMocks();
  useWorkspaceStore.setState({ workspaces: [{ id: 'ws', name: 'Project', directories: ['/first', '/source'] }] });
  useTabMetadataStore.setState({ metadata: {} });
  useWorkspaceLayoutStore.getState().setLayout('ws', {
    updatedAt: '', activePaneId: 'pane', root: { type: 'pane', id: 'pane', activeTabId: 'first', tabs: [
      { id: 'first', name: 'First', sessionName: 'first', order: 0, cwd: '/first' },
      { id: 'source', name: 'Source', sessionName: 'source', order: 1, cwd: '/source' },
    ] },
  });
  useTabStore.getState().initTab('source', { workspaceId: 'ws', agentSessionId: 'original', agentProviderId: 'codex' });
  entry = snapshotNotification('source', useTabStore.getState().tabs.source, 'Question', 'Choose a color', 'q1');
  vi.mocked(history.read).mockResolvedValue([entry]);
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => root.render(createElement(NotificationCenter)));
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

const click = async (selector: string) => {
  const button = document.querySelector<HTMLButtonElement>(selector);
  expect(button).toBeTruthy();
  await act(async () => button!.click());
};

it('opens an answered question from the bell after its original toast is gone', async () => {
  await click('[aria-label="centerTitle"]');
  expect(document.querySelector('li')?.textContent).toContain('Choose a color');
  await click('li button');
  expect(navigateToTab).toHaveBeenCalledWith('ws', 'source');
  expect(container.querySelector('button')?.getAttribute('aria-expanded')).toBe('false');
});

it('resumes the saved identity when the original tab was reused and keeps failed entries available', async () => {
  useTabStore.getState().initTab('source', { agentSessionId: 'replacement' });
  vi.mocked(navigateToSession).mockResolvedValue(false);
  await click('[aria-label="centerTitle"]');
  await click('li button');
  expect(navigateToTab).not.toHaveBeenCalled();
  expect(navigateToSession).toHaveBeenCalledWith(expect.objectContaining({ ...entry, workspaceDir: '/source' }), null, false);
  expect(document.querySelector('[role="alert"]')?.textContent).toBe('sourceUnavailable');
  vi.mocked(navigateToSession).mockResolvedValue(true);
  await click('li button');
  expect(container.querySelector('button')?.getAttribute('aria-expanded')).toBe('false');
});

it('prefers the latest cwd for the source tab and keeps it after the tab closes', () => {
  useTabMetadataStore.setState({ metadata: { source: { cwd: '/source/nested' } } });
  const notification = snapshotNotification('source', useTabStore.getState().tabs.source, '', '');
  useTabMetadataStore.setState({ metadata: {} });
  useWorkspaceLayoutStore.setState({ layouts: {} });
  expect(notification.workspaceDir).toBe('/source/nested');
  expect(snapshotNotification('source', useTabStore.getState().tabs.source, '', '').workspaceDir).toBeNull();
});

it('distinguishes successive calls and shares a stop event identity across delivery channels', () => {
  const source = useTabStore.getState().tabs.source;
  expect(snapshotNotification('source', source, '', '', 'q2').id).not.toBe(entry.id);
  const stopped = { ...source, cliState: 'ready-for-review' as const, lastEvent: { name: 'stop' as const, seq: 1, at: 123 } };
  expect(snapshotNotification('source', { ...stopped, readyForReviewAt: 150 }, 'Toast', '').id)
    .toBe(snapshotNotification('source', { ...stopped, readyForReviewAt: 130 }, 'Native', '').id);
  expect(snapshotNotification('source', { ...stopped, lastEvent: { ...stopped.lastEvent, seq: 2 } }, '', '').id)
    .not.toBe(snapshotNotification('source', stopped, '', '').id);
});

it('keeps the panel open when both the source and reused tab lack a session identity', async () => {
  useTabStore.getState().initTab('source', { agentSessionId: null, agentProviderId: undefined });
  vi.mocked(history.read).mockResolvedValue([{ ...entry, agentSessionId: null, providerId: 'claude' }]);
  await click('[aria-label="centerTitle"]');
  await click('li button');
  expect(navigateToTab).not.toHaveBeenCalled();
  expect(navigateToSession).not.toHaveBeenCalled();
  expect(document.querySelector('[role="alert"]')?.textContent).toBe('sourceUnavailable');
});

it('shows the localized memory copy once and shows a read failure only without visible records', async () => {
  vi.mocked(history.read).mockRejectedValue(new Error('IndexedDB unavailable'));
  await click('[aria-label="centerTitle"]');
  expect(document.querySelector('[role="status"]')?.textContent).toBe('historyUnavailable');
  const local = { ...entry, title: '任务完成', body: '来自当前页面的完整提醒' };
  await act(async () => recordNotification(local));
  expect(document.querySelector('[role="status"]')).toBeNull();
  vi.mocked(history.read).mockResolvedValue([{ ...entry, title: 'Task Complete', body: 'short' }]);
  await act(async () => { window.dispatchEvent(new Event('focus')); });
  expect(document.querySelectorAll('li')).toHaveLength(1);
  expect(document.querySelector('li')?.textContent).toContain(local.title + local.body);
});
