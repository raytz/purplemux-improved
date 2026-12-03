import type { ITaskNotification } from '@/lib/task-notification';

export const read: () => Promise<ITaskNotification[]>;
export const save: (entry: ITaskNotification) => Promise<void>;
export const channelName: string;
