import { useEffect } from 'react';
import useTabStore from '@/hooks/use-tab-store';
import type { ITabState } from '@/hooks/use-tab-store';
import useConfigStore from '@/hooks/use-config-store';
import { navigateToTab } from '@/hooks/use-layout';
import isElectron from '@/hooks/use-is-electron';
import { recordNotification, snapshotNotification } from '@/hooks/use-notification-history';

interface IElectronAPI {
  showNotification: (title: string, body: string, notificationId?: string) => Promise<boolean>;
  setDockBadge: (count: number) => Promise<void>;
  onNotificationClick: (callback: (notificationId?: string) => void) => () => void;
}

const getElectronAPI = (): IElectronAPI | null => {
  if (!isElectron) return null;
  return (window as unknown as { electronAPI: IElectronAPI }).electronAPI;
};

let lastNotifiedTabId: string | null = null;
let lastNotifiedWorkspaceId: string | null = null;

export const showQuestionNativeNotification = (tabId: string, tab: ITabState, title: string, body: string, questionId: string) => {
  const api = getElectronAPI();
  if (!api || !useConfigStore.getState().notificationsEnabled) return;
  const notificationId = JSON.stringify([tabId, tab.workspaceId, tab.agentProviderId, tab.agentSessionId, questionId]);
  void api.showNotification(title, body, notificationId).catch(() => {});
};

const useNativeNotification = () => {
  useEffect(() => {
    const api = getElectronAPI();
    if (!api) return;

    const unsubClick = api.onNotificationClick((notificationId) => {
      if (notificationId) {
        try {
          const [tabId, workspaceId, providerId, sessionId, questionId] = JSON.parse(notificationId);
          const tab = useTabStore.getState().tabs[tabId];
          if (tab?.workspaceId === workspaceId && tab.agentSessionId === sessionId
            && (tab.agentProviderId ?? null) === providerId
            && tab.pendingUserQuestions?.some((question) => question.id === questionId)) {
            navigateToTab(workspaceId, tabId);
          }
        } catch { /* Ignore notifications from an incompatible renderer. */ }
        return;
      }
      if (lastNotifiedTabId && lastNotifiedWorkspaceId) {
        navigateToTab(lastNotifiedWorkspaceId, lastNotifiedTabId);
      }
    });

    const unsubStore = useTabStore.subscribe((state, prev) => {
      const enabled = useConfigStore.getState().notificationsEnabled;
      let notified = false;
      let attentionCount = 0;

      for (const [tabId, tab] of Object.entries(state.tabs)) {
        if (tab.cliState === 'ready-for-review' || tab.cliState === 'needs-input' || tab.pendingUserQuestions?.length) attentionCount++;

        if (notified || !enabled) continue;
        const prevTab = prev.tabs[tabId];
        if (!prevTab || prevTab.cliState === tab.cliState) continue;
        const body = tab.lastUserMessage
          ? tab.lastUserMessage.slice(0, 100)
          : tab.tabName || tabId;
        if (tab.cliState === 'ready-for-review' || (tab.cliState === 'needs-input' && !tab.pendingUserQuestions?.length)) {
          const title = tab.cliState === 'ready-for-review' ? 'Task Complete' : 'Input Required';
          const entry = snapshotNotification(tabId, tab, title, body);
          void api.showNotification(title, body).then((shown) => {
            if (shown) recordNotification(entry);
          }).catch(() => {});
          lastNotifiedTabId = tabId;
          lastNotifiedWorkspaceId = tab.workspaceId;
          notified = true;
        }
      }

      api.setDockBadge(attentionCount);
    });

    return () => {
      unsubClick();
      unsubStore();
    };
  }, []);
};

export default useNativeNotification;
