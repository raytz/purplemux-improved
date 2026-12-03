import { useEffect, useState } from 'react';
import { nanoid } from 'nanoid';
import * as history from '@public/notification-history.js';
import type { ITabState } from '@/hooks/use-tab-store';
import useWorkspaceStore from '@/hooks/use-workspace-store';
import useTabMetadataStore from '@/hooks/use-tab-metadata-store';
import useWorkspaceLayoutStore from '@/hooks/use-workspace-layout-store';
import { collectAllTabs } from '@/lib/layout-tree';
import { getTabAgentProviderId } from '@/lib/tab-agent-identity';
import { notificationOccurrence, taskNotificationId, type ITaskNotification } from '@/lib/task-notification';

const transientIds = new WeakMap<ITabState, string>();
const inMemory = new Map<string, ITaskNotification>();

export const snapshotNotification = (tabId: string, tab: ITabState, title: string, body: string, questionId?: string): ITaskNotification => {
  const workspace = useWorkspaceStore.getState().workspaces.find((item) => item.id === tab.workspaceId);
  const layout = useWorkspaceLayoutStore.getState().layouts[tab.workspaceId];
  const sourceDirectory = useTabMetadataStore.getState().metadata[tabId]?.cwd
    ?? (layout && collectAllTabs(layout.root).find((item) => item.id === tabId)?.cwd);
  const providerId = getTabAgentProviderId(tab) === 'codex' ? 'codex' : 'claude';
  const sessionId = tab.agentSessionId ?? null;
  let occurrence = questionId ?? notificationOccurrence(tab.cliState, tab.lastEvent, tab.readyForReviewAt);
  if (occurrence == null) {
    occurrence = transientIds.get(tab) ?? nanoid();
    transientIds.set(tab, occurrence);
  }
  return {
    id: taskNotificationId(tab.workspaceId, tabId, providerId, sessionId, tab.cliState, occurrence, questionId),
    sentAt: Date.now(), title, body, tabId, providerId, agentSessionId: sessionId,
    workspaceId: tab.workspaceId, workspaceName: workspace?.name || tab.workspaceId,
    workspaceDir: sourceDirectory || null,
  };
};

export const recordNotification = (entry: ITaskNotification) => {
  if (!inMemory.has(entry.id)) {
    inMemory.set(entry.id, entry);
    if (inMemory.size > 100) inMemory.delete(inMemory.keys().next().value!);
  }
  window.dispatchEvent(new Event(history.channelName));
  void history.save(entry).catch(() => {});
};

export const useNotificationHistory = () => {
  const [entries, setEntries] = useState<ITaskNotification[] | null>(null);
  const [storageFailed, setStorageFailed] = useState(false);
  useEffect(() => {
    let generation = 0;
    const refresh = async () => {
      const request = ++generation;
      let saved: ITaskNotification[] = [];
      let failed = false;
      try { saved = await history.read(); } catch { failed = true; }
      if (request !== generation) return;
      const combined = new Map([...saved.map((entry) => [entry.id, entry] as const), ...inMemory]);
      setEntries([...combined.values()].sort((first, second) => second.sentAt - first.sentAt).slice(0, 100));
      setStorageFailed(failed);
    };
    const channel = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel(history.channelName);
    channel?.addEventListener('message', refresh);
    window.addEventListener(history.channelName, refresh);
    window.addEventListener('focus', refresh);
    void refresh();
    return () => {
      generation++;
      channel?.close();
      window.removeEventListener(history.channelName, refresh);
      window.removeEventListener('focus', refresh);
    };
  }, []);
  return { entries, storageFailed };
};
