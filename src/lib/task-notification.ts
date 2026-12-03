import type { TSessionNavigationTarget } from '@/types/session-history';
import type { ILastEvent } from '@/types/status';

export interface ITaskNotification extends TSessionNavigationTarget {
  id: string;
  title: string;
  body: string;
  sentAt: number;
}

export const taskNotificationId = (
  workspaceId: string, tabId: string, providerId: string, sessionId: string | null,
  kind: string, occurrence: string | number, questionId?: string,
) => JSON.stringify([workspaceId, tabId, providerId, sessionId, questionId ? 'question' : kind, questionId ?? occurrence]);

export const notificationOccurrence = (kind: string, lastEvent?: ILastEvent | null, readyAt?: number | null) => {
  if (lastEvent?.name === (kind === 'needs-input' ? 'notification' : 'stop')) {
    return `${lastEvent.at}:${lastEvent.seq}`;
  }
  return readyAt ?? null;
};
