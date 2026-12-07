import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import { describe, expect, it } from 'vitest';
import { countMessages } from '@/pages/api/timeline/message-counts';

describe('countMessages', () => {
  it('counts Codex user and assistant event messages', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'purplemux-message-counts-'));
    const jsonlPath = path.join(dir, 'codex.jsonl');
    const lines = [
      {
        type: 'session_meta',
        payload: { id: 'session-1' },
      },
      {
        type: 'event_msg',
        payload: {
          type: 'user_message',
          message: 'hello codex',
        },
      },
      {
        type: 'event_msg',
        payload: {
          type: 'agent_message',
          message: 'hello user',
        },
      },
      {
        type: 'response_item',
        payload: {
          type: 'function_call',
          name: 'exec_command',
        },
      },
      {
        type: 'response_item',
        payload: {
          type: 'function_call',
          name: 'write_stdin',
        },
      },
    ];

    await fs.writeFile(jsonlPath, lines.map((line) => JSON.stringify(line)).join('\n') + '\n');

    await expect(countMessages(jsonlPath)).resolves.toMatchObject({
      userCount: 1,
      assistantCount: 1,
      toolCount: 1,
      toolBreakdown: { exec_command: 1 },
    });
  });

  it('excludes envelope-only Claude records from the user count', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'purplemux-message-counts-'));
    const jsonlPath = path.join(dir, 'claude.jsonl');
    const lines = [
      { type: 'user', message: { role: 'user', content: 'hello' } },
      { type: 'user', message: { role: 'user', content: '<system-reminder>hidden</system-reminder>' } },
      {
        type: 'user',
        message: {
          role: 'user',
          content: [{ type: 'text', text: '<teammate-message>hidden</teammate-message>' }, { type: 'text', text: ' ' }],
        },
      },
      { type: 'user', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 't', content: 'out' }] } },
      { type: 'assistant', uuid: 'a1', message: { content: [{ type: 'text', text: 'hi' }] } },
    ];

    await fs.writeFile(jsonlPath, lines.map((line) => JSON.stringify(line)).join('\n') + '\n');

    await expect(countMessages(jsonlPath)).resolves.toMatchObject({
      userCount: 1,
      assistantCount: 1,
      toolCount: 0,
    });
  });
});
