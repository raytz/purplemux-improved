import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import dayjs from 'dayjs';
import { expect, it, vi } from 'vitest';
import { claudeUser, claudeToolResult, jsonl } from '../../helpers/timeline-fixtures';

it('excludes pure envelopes in session, project and rebuilt historical overview counts', async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'pmux-protocol-stats-'));
  const home = vi.spyOn(os, 'homedir').mockReturnValue(directory);
  try {
    const { parseAllSessions, parseAllProjects } = await import('@/lib/stats/jsonl-parser');
    const { getStatsCache } = await import('@/lib/stats/stats-cache');
    const projects = path.join(directory, '.claude/projects/sample');
    const stats = path.join(directory, '.purplemux/stats');
    await Promise.all([fs.mkdir(projects, { recursive: true }), fs.mkdir(stats, { recursive: true })]);
    const date = dayjs().subtract(1, 'day').format('YYYY-MM-DD');
    await fs.writeFile(path.join(stats, 'cache.json'), JSON.stringify({
      version: 3, lastComputedDate: date,
      days: { [date]: { messageCount: 9, sessionCount: 1, toolCallCount: 0, hourCounts: { 12: 9 }, modelTokens: {}, sessions: [] } },
    }));
    const event = '<task-notification><task-id>a</task-id><summary>Monitor</summary><event>idle</event></task-notification>';
    const done = '<task-notification><task-id>a</task-id><status>completed</status><summary>Finished</summary></task-notification>';
    const group = '<teammate-message>hidden</teammate-message>';
    const records = [
      claudeUser(event), claudeUser(done), claudeUser([{ type: 'text', text: group }, { type: 'text', text: ' ' }]),
      claudeUser(`${group}keep`), claudeUser('<command-name>/model</command-name>'),
      claudeUser([{ type: 'text', text: event }, { type: 'image', source: { type: 'base64', data: 'YQ==' } }]),
      claudeToolResult('output'), claudeUser(''),
      { type: 'assistant', message: { model: 'test', content: [], usage: { input_tokens: 3 } } },
      claudeUser(event),
    ].map((record, index) => ({
      ...record, sessionId: 's1', timestamp: `${date}T12:00:0${index}Z`,
    }));
    await fs.writeFile(path.join(projects, 'session.jsonl'), jsonl(records));
    expect(await parseAllSessions('all')).toMatchObject([{
      sessionId: 's1', messageCount: 5, totalTokens: 3,
      startedAt: records[0].timestamp, lastActivityAt: records.at(-1)!.timestamp,
    }]);
    expect(await parseAllProjects('all')).toMatchObject([{ sessionCount: 1, messageCount: 5, totalTokens: 3 }]);
    const overview = await getStatsCache();
    expect(overview).toMatchObject({
      totalMessages: 5, totalSessions: 1, longestSession: { messageCount: 5, duration: 9000 },
      dailyActivity: [{ date, messageCount: 5, sessionCount: 1 }],
    });
    expect(Object.values(overview.hourCounts)).toEqual([5]);
    const rebuilt = JSON.parse(await fs.readFile(path.join(stats, 'cache.json'), 'utf8'));
    expect(rebuilt.version).toBe(4);
    expect(rebuilt.days[date].messageCount).toBe(5);
  } finally {
    home.mockRestore();
    await fs.rm(directory, { recursive: true, force: true });
  }
}, 30000);

it('rebuilds a current-version cache file whose structure is incomplete', async () => {
  vi.resetModules();
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'pmux-protocol-stats-'));
  const home = vi.spyOn(os, 'homedir').mockReturnValue(directory);
  try {
    const { getStatsCache } = await import('@/lib/stats/stats-cache');
    const projects = path.join(directory, '.claude/projects/sample');
    const stats = path.join(directory, '.purplemux/stats');
    await Promise.all([fs.mkdir(projects, { recursive: true }), fs.mkdir(stats, { recursive: true })]);
    const date = dayjs().subtract(1, 'day').format('YYYY-MM-DD');
    await fs.writeFile(path.join(stats, 'cache.json'), JSON.stringify({ version: 4, lastComputedDate: date }));
    const records = [
      claudeUser('hello'), claudeUser('<system-reminder>hidden</system-reminder>'),
    ].map((record, index) => ({
      ...record, sessionId: 's1', timestamp: `${date}T12:00:0${index}Z`,
    }));
    await fs.writeFile(path.join(projects, 'session.jsonl'), jsonl(records));

    const overview = await getStatsCache();
    expect(overview).toMatchObject({ totalMessages: 1, totalSessions: 1 });
    const rebuilt = JSON.parse(await fs.readFile(path.join(stats, 'cache.json'), 'utf8'));
    expect(rebuilt.version).toBe(4);
    expect(rebuilt.days[date].messageCount).toBe(1);
  } finally {
    home.mockRestore();
    await fs.rm(directory, { recursive: true, force: true });
  }
}, 30000);
