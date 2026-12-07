import fs from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { parseJsonlContent, parseSessionFile, parseIncremental, readClaudeTurn } from '@/lib/session-parser';

const baselinePath = fileURLToPath(new URL('../../fixtures/transcript-notification-baseline.jsonl', import.meta.url));

describe('transcript notification baseline', () => {
  it('replays the 14 real deliveries of the main transcript', async () => {
    const records = (await fs.readFile(baselinePath, 'utf-8')).split('\n').filter((line) => line.trim());
    expect(records).toHaveLength(14);

    for (const page of [await parseSessionFile(baselinePath), await parseIncremental(baselinePath, 0)]) {
      const entries = 'newEntries' in page ? page.newEntries : page.entries;
      expect(entries).toHaveLength(14);
      expect(entries.every((entry) => entry.type === 'task-notification')).toBe(true);
      expect(new Set(entries.map((entry) => entry.id)).size).toBe(14);

      const events = entries.filter((entry) => 'event' in entry);
      expect(events).toHaveLength(5);
      expect(events.every((entry) => !('status' in entry))).toBe(true);

      const statuses = entries.filter((entry) => 'status' in entry);
      expect(statuses).toHaveLength(9);
      expect(statuses.filter((entry) => entry.status === 'completed')).toHaveLength(8);
      expect(statuses.filter((entry) => entry.status === 'killed')).toHaveLength(1);
      expect(statuses.every((entry) => !('event' in entry))).toBe(true);
    }
  });

  it('keeps the baseline out of the session summary and out of the turn boundary', async () => {
    const initial = await parseSessionFile(baselinePath);
    expect(initial.summary).toBeUndefined();

    const turn = await readClaudeTurn(baselinePath);
    expect(turn.entries).toHaveLength(14);
    expect(turn.entries.every((entry) => entry.type === 'task-notification')).toBe(true);
    expect(turn.summary).toBeUndefined();

    const parsed = parseJsonlContent(await fs.readFile(baselinePath, 'utf-8'));
    expect(parsed.filter((entry) => entry.type === 'user-message')).toHaveLength(0);
  });

  it('keeps the result body and usage fields of the real delivery shapes', async () => {
    const entries = (await parseSessionFile(baselinePath)).entries;
    const notifications = entries.filter((entry) => entry.type === 'task-notification');

    expect(notifications.some((entry) => 'result' in entry && entry.result?.length)).toBe(true);
    expect(notifications.some((entry) => 'usage' in entry && entry.usage?.toolUses)).toBe(true);
    expect(notifications.some((entry) => 'usage' in entry && entry.usage?.durationMs != null)).toBe(true);
  });
});
