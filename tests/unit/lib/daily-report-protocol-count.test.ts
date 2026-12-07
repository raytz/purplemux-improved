import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import dayjs from 'dayjs';
import { expect, it, vi } from 'vitest';
import { claudeUser, jsonl } from '../../helpers/timeline-fixtures';

const { callAgentText } = vi.hoisted(() => ({
  callAgentText: vi.fn(async (..._args: unknown[]) => '[BRIEF]\nbrief\n[DETAIL]\ndetail'),
}));

vi.mock('@/lib/agent-text', () => ({ callAgentText }));

it('keeps envelope-only Claude records out of the daily report session summary', async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'pmux-daily-report-'));
  const home = vi.spyOn(os, 'homedir').mockReturnValue(directory);
  try {
    const projects = path.join(directory, '.claude/projects/sample');
    await fs.mkdir(projects, { recursive: true });
    const date = dayjs().format('YYYY-MM-DD');
    const notification = `<task-notification><result>${'internal'.repeat(80)}</result></task-notification>`;
    const records = [
      claudeUser(`${notification}string request`),
      claudeUser('<system-reminder>hidden</system-reminder>'),
      claudeUser('<local-command-stdout>output</local-command-stdout>'),
      claudeUser('<command-name>/model</command-name><command-message>switch</command-message>'),
    ].map((record, index) => ({
      ...record, sessionId: 's1', timestamp: `${date}T12:00:0${index}Z`,
    }));
    await fs.writeFile(path.join(projects, 'session.jsonl'), jsonl(records));
    await fs.writeFile(path.join(projects, 'array.jsonl'), jsonl([{
      ...records[0], sessionId: 's2', ...claudeUser([
        { type: 'text', text: notification }, { type: 'text', text: 'array request' },
      ]),
    }]));
    await fs.writeFile(path.join(projects, 'command.jsonl'), jsonl([records[3]]));

    const { generateDailyReport } = await import('@/lib/stats/daily-report-builder');
    await generateDailyReport(date, true, 'en', 'claude');

    expect(callAgentText).toHaveBeenCalledTimes(1);
    const promptData = String(callAgentText.mock.calls[0][1]);
    expect(promptData).toContain('msgs=2');
    expect(promptData).toContain('string request');
    expect(promptData).toContain('array request');
    expect(promptData).toContain('[Command: model]');
    expect(promptData).not.toContain('<task-notification>');
    expect(promptData).not.toContain('internal');
    expect(promptData).not.toContain('<system-reminder>');
    expect(promptData).not.toContain('<local-command-stdout>');
  } finally {
    home.mockRestore();
    await fs.rm(directory, { recursive: true, force: true });
  }
}, 30000);
