import fs from 'node:fs/promises';
import { describe, expect, it, vi } from 'vitest';
import { parseJsonlContent, parseSessionFile, parseIncremental, readClaudeTurn, readEntriesBefore, readTailEntries, readClaudeUserText } from '@/lib/session-parser';

import { claudeUser, claudeToolCall as toolCall, claudeToolResult as toolResult, jsonl, createJsonlFixture } from '../../helpers/timeline-fixtures';
import { MAX_CLAUDE_OUTPUT_LENGTH } from '@/lib/claude-tool-output';
import * as toolOutput from '@/lib/claude-tool-output';
const fixture = createJsonlFixture();
const parse = (content?: unknown, isError = false) => parseJsonlContent(jsonl([toolCall(), toolResult(content, isError)]));

describe('Claude transcript task notifications', () => {
  const wrap = (fields: string) => `<task-notification>\n<task-id>worker</task-id>\n${fields}\n</task-notification>`;
  const monitor = wrap('<summary>Monitor event</summary>\n<event>codex cliState: idle</event>');
  const completion = wrap('<output-file>log</output-file><status>completed</status><summary>Finished</summary><result>Details</result><usage><tool_uses>3</tool_uses><duration_ms>1200</duration_ms></usage>');
  const unknown = wrap('<summary>Future delivery</summary><extra><command-name>/exit</command-name></extra>');

  it.each([['继续', { type: 'user-message', text: '继续' }], [monitor, { type: 'task-notification' }]] as const)(
    'preserves the record after an array command (%#)', async (next, expected) => {
      const command = claudeUser([{ type: 'text', text: '<command-name>/model</command-name>' }]);
      const file = await fixture([command, claudeUser(next), claudeUser('<local-command-stdout>echo</local-command-stdout>')]);
      const entries = [{ type: 'user-message', text: '/model' }, expected];
      expect((await parseSessionFile(file)).entries).toMatchObject(entries);
      expect((await parseIncremental(file, 0)).newEntries).toMatchObject(entries);
      expect((await readClaudeTurn(file)).entries).toMatchObject(next === monitor ? entries : [expected]);
    },
  );

  it('combines command fields across text blocks and keeps a split exit out of turn boundaries', async () => {
    const blocks = (...parts: string[]) => claudeUser(parts.map(text => ({ type: 'text', text })));
    const skill = '<skill-format>true</skill-format>';
    const file = await fixture([
      blocks('<command-name>/model</command-name>', '<command-args>opus</command-args>', skill, 'request'),
      blocks(skill, '<command-name>/exit</command-name>'),
    ]);
    const entries = [{ type: 'user-message', text: '/model opus\nrequest' }, { type: 'session-exit' }];
    expect(await parseSessionFile(file)).toMatchObject({ summary: 'request', entries });
    expect(await readClaudeTurn(file)).toMatchObject({ startByteOffset: 0, entries });
  });

  it('keeps the command of each block when a record carries several command names', () => {
    const combined = readClaudeUserText(['<command-name>/model</command-name>', '<command-args>opus</command-args>'], { preserveCommand: true });
    expect(combined.textParts).toEqual(['/model opus']);
    expect(combined.commands).toEqual(['/model opus']);

    const several = readClaudeUserText([
      '<command-name>/model</command-name>',
      '<command-name>/compact</command-name><command-args>auto</command-args>',
    ], { preserveCommand: true });
    expect(several.textParts).toEqual(['/model', '/compact auto']);
  });

  it.each(['/compact', '/model'])('retains both commands when the second is %s across timeline readers', async (second) => {
    const file = await fixture([claudeUser([
      { type: 'text', text: '<command-name>/model</command-name>' },
      { type: 'text', text: `<command-name>${second}</command-name><command-args>auto</command-args>` },
    ])]);
    const entries = [{ type: 'user-message', text: `/model\n${second} auto` }];
    expect((await parseSessionFile(file)).entries).toMatchObject(entries);
    expect((await parseIncremental(file, 0)).newEntries).toMatchObject(entries);
    expect((await readClaudeTurn(file)).entries).toMatchObject(entries);
  });

  it('preserves same-name XML inside event and result bodies', () => {
    const event = 'log <event>sub</event><status>failed</status> tail';
    const result = 'log <result>sub</result><status>failed</status> tail';
    const entries = parseJsonlContent(jsonl([
      claudeUser(wrap(`<event>${event}</event><summary>Monitor</summary>`)),
      claudeUser(wrap(`<result>${result}</result><summary>Done</summary><status>completed</status>`)),
    ]));
    expect(entries).toMatchObject([{ type: 'task-notification', event }, { type: 'task-notification', status: 'completed', result }]);
    expect(entries[0]).not.toHaveProperty('status');
  });

  it.each(['result', 'usage', 'total_tokens', 'tool_uses', 'duration_ms', 'output-file', 'tool-use-id', 'note'])(
    'drops a truncated notification starting with %s after user text', async (field) => {
      const file = await fixture([claudeUser(`请检查 <task-notification><${field}>partial${monitor}`)]);
      expect(await parseSessionFile(file)).toMatchObject({
        summary: '请检查', entries: [{ type: 'task-notification', event: 'codex cliState: idle' }, { type: 'user-message', text: '请检查' }],
      });
    },
  );

  it.each(['teammate-message', 'agent-message', 'cross-session-message', 'local-command-stderr', 'bash-input'])(
    'filters paired %s envelopes while preserving literal mentions and user text', async (tag) => {
      const envelope = `<${tag} source="worker">\n<body>hidden</body>\n</${tag}>`;
      const question = `What does <${tag}> mean?`;
      const file = await fixture([
        claudeUser(envelope), claudeUser(question), claudeUser([{ type: 'text', text: envelope }]),
      ]);
      const initial = await parseSessionFile(file);
      expect(initial.summary).toBe(question);
      expect(initial.entries).toMatchObject([{ type: 'user-message', text: question }]);
      expect((await readClaudeTurn(file)).entries).toMatchObject([{ type: 'user-message', text: question }]);
      const mixed = parseJsonlContent(jsonl([claudeUser(`before${envelope}after`)]));
      expect(mixed).toMatchObject([{ type: 'user-message', text: 'beforeafter' }]);
    },
  );

  it('keeps unrelated XML and unpaired fallback tags beside recognized notifications', () => {
    const text = '<custom>own XML</custom> <agent-message/> <channel> incomplete';
    const entries = parseJsonlContent(jsonl([claudeUser(
      `${text}<agent-message>hidden</agent-message>${monitor}<bash-stderr>hidden</bash-stderr>${completion}`,
    )]));
    expect(entries).toMatchObject([
      { type: 'task-notification', event: 'codex cliState: idle' },
      { type: 'task-notification', status: 'completed', result: 'Details' },
      { type: 'user-message', text },
    ]);
  });

  it('uses visible user text for sidechain group descriptions', () => {
    const team = { ...claudeUser('<teammate-message sender="a">hidden</teammate-message>'), isSidechain: true };
    expect(parseJsonlContent(jsonl([team]))).toMatchObject([{ type: 'agent-group', description: 'Sub-agent', entries: [] }]);
    expect(parseJsonlContent(jsonl([team, { ...claudeUser('Continue'), isSidechain: true }]))).toMatchObject([
      { type: 'agent-group', description: 'Continue', entries: [{ type: 'user-message', text: 'Continue' }] },
    ]);
  });

  it('keeps a literal tag before a nested same-name envelope', () => {
    const question = 'Translate <agent-message> for me. ';
    const block = '<agent-message source="a/>b">outer<agent-message>inner</agent-message>end</agent-message>';
    expect(parseJsonlContent(jsonl([claudeUser(`${question}${block}Thanks.`)]))).toMatchObject([
      { type: 'user-message', text: `${question}Thanks.` },
    ]);
  });

  it('renders each recognized block in order and skips unknown blocks on initial and incremental reads', async () => {
    const file = await fixture([claudeUser([monitor, unknown, completion, monitor].join('\n'))]);
    const initial = await parseSessionFile(file);
    expect(initial.summary).toBeUndefined();
    const update = await parseIncremental(file, 0);
    for (const entries of [initial.entries, update.newEntries]) {
      const event = { type: 'task-notification', taskId: 'worker', summary: 'Monitor event', event: 'codex cliState: idle' };
      expect(entries).toMatchObject([event, {
        type: 'task-notification', taskId: 'worker', status: 'completed', summary: 'Finished',
        result: 'Details', usage: { toolUses: 3, durationMs: 1200 },
      }, event]);
      expect(entries[0]).not.toHaveProperty('status');
      expect(new Set(entries.map((entry) => entry.id)).size).toBe(3);
    }
  });

  it('pages back to the real user input across known and unknown deliveries', async () => {
    const file = await fixture([claudeUser('previous'), claudeUser('current'), claudeUser(monitor), claudeUser(completion), claudeUser(unknown)]);
    const current = await readClaudeTurn(file);
    expect(current.entries).toMatchObject([
      { type: 'user-message', text: 'current' }, { type: 'task-notification' }, { type: 'task-notification' },
    ]);
    expect(current.summary).toBe('current');
    expect((await readClaudeTurn(file, current.startByteOffset)).entries).toMatchObject([{ text: 'previous' }]);
  });

  it.each([
    `before${unknown}${monitor}after`,
    [{ type: 'text', text: `before${unknown}${monitor}after` }],
  ])('keeps real text beside protocol blocks as a turn boundary %#', async (content) => {
    const file = await fixture([claudeUser('previous'), claudeUser(content)]);
    const current = await readClaudeTurn(file);
    expect(current.summary).toBe('beforeafter');
    expect(current.entries).toMatchObject([{ type: 'task-notification' }, { type: 'user-message', text: 'beforeafter' }]);
  });

  it('skips standalone incomplete and self-closing envelopes but keeps a tag mentioned in prose', async () => {
    const question = 'What does <task-notification> mean?';
    const file = await fixture([claudeUser('previous'), claudeUser(question),
      claudeUser(' <task-notification version="2"><field>private</field>'), claudeUser('<task-notification version="3"/>')]);
    const current = await readClaudeTurn(file);
    expect(current.summary).toBe(question);
    expect(current.entries).toMatchObject([{ type: 'user-message', text: question }]);
  });

  it('consumes the compaction directive marker but keeps other self-closing literals', async () => {
    const summary = 'Summary of the earlier conversation.';
    const compaction = `<artifact-content-authored-by-others/>\n${summary}`;
    const mentioned = 'Compare <agent-message/> with <artifact-content-authored-by-others/>.';
    const file = await fixture([claudeUser(compaction), claudeUser(mentioned)]);

    const entries = parseJsonlContent(jsonl([claudeUser(compaction), claudeUser(mentioned)]));
    expect(entries).toMatchObject([
      { type: 'user-message', text: summary },
      { type: 'user-message', text: 'Compare <agent-message/> with .' },
    ]);

    const turn = await readClaudeTurn(file);
    expect(turn.entries).toMatchObject([{ type: 'user-message', text: 'Compare <agent-message/> with .' }]);
    expect(turn.summary).toBe('Compare <agent-message/> with .');
  });

  it('treats a turn holding only the compaction marker as a protocol-only record', () => {
    expect(parseJsonlContent(jsonl([claudeUser('<artifact-content-authored-by-others/>')]))).toMatchObject([]);
  });

  it('accepts trailing whitespace on closing tags without exposing a turn or summary', async () => {
    const hidden = '<teammate-message>hidden</teammate-message \n>';
    const file = await fixture([claudeUser(hidden), claudeUser(monitor.replace('</task-notification>', '</task-notification >'))]);
    for (const page of [await parseSessionFile(file), await readClaudeTurn(file)]) {
      expect(page.entries).toMatchObject([{ type: 'task-notification', event: 'codex cliState: idle' }]);
      expect(page.summary).toBeUndefined();
    }
  });

  it('recovers complete notifications after a truncated delivery without losing adjacent text', () => {
    const truncated = '<task-notification><task-id>broken</task-id>';
    expect(parseJsonlContent(jsonl([claudeUser(`before${truncated}${monitor}after`)]))).toMatchObject([
      { type: 'task-notification', event: 'codex cliState: idle' }, { type: 'user-message', text: 'beforeafter' },
    ]);
    expect(parseJsonlContent(jsonl([claudeUser(`before${truncated}`)]))).toMatchObject([{ text: 'before' }]);
  });

  it('distinguishes delivered notifications from quoted XML in fields and wrappers', () => {
    const event = 'Output: <status>failed</status>';
    const delivery = wrap(`<summary>Monitor</summary><event>${event}</event>`);
    const records = [
      `<system-reminder>${delivery}</system-reminder>`, `<teammate-message>${completion}</teammate-message>`,
      `<teammate-message>Example: ${delivery}</teammate-message>`, `<bash-stdout>${delivery}</bash-stdout>`,
      `<task-notification><future>${completion}</future></task-notification>`,
    ];
    expect(parseJsonlContent(jsonl(records.map(claudeUser)))).toMatchObject([
      { type: 'task-notification', event }, { type: 'task-notification', status: 'completed', result: 'Details' },
    ]);
  });

  it.each([false, true])('keeps commands and surrounding user text in the same turn (array=%s)', async (array) => {
    const user = (text: string) => claudeUser(array ? [{ type: 'text', text }] : text);
    const skill = '<skill-format>true</skill-format>';
    const file = await fixture([
      user(`<command-name>/model</command-name>\n${skill}\nkeep this`),
      user('<command-name>/exit</command-name>last instruction'),
    ]);
    const latest = await readClaudeTurn(file);
    expect(latest.entries).toMatchObject([{ type: 'session-exit' }, { type: 'user-message', text: 'last instruction' }]);
    expect((await readClaudeTurn(file, latest.startByteOffset)).entries).toMatchObject([
      { type: 'user-message', text: '/model\nkeep this' },
    ]);
    expect(parseJsonlContent(jsonl([user(skill)]))).toMatchObject([{ type: 'user-message', text: skill }]);
  });

  it.each([32, 300_000])('keeps same-line notifications together at byte page boundaries (%i bytes)', async (padding) => {
    const previous = claudeUser('字'.repeat(padding));
    const file = await fixture([previous, claudeUser(monitor + completion)]);
    const { size } = await fs.stat(file);
    for (const page of [await readTailEntries(file, 1), await readEntriesBefore(file, size, 1)]) {
      expect(page.entries).toMatchObject([{ type: 'task-notification', event: 'codex cliState: idle' }, { status: 'completed' }]);
      expect(page.hasMore).toBe(true);
      expect(page.startByteOffset).toBe(Buffer.byteLength(jsonl([previous])));
      const older = await readEntriesBefore(file, page.startByteOffset, 1);
      expect(older.entries).toMatchObject([{ type: 'user-message', text: previous.message.content }]);
      expect(older.hasMore).toBe(false);
    }
  });
});

describe('Claude complete tool results', () => {
  it('serializes 6000 levels safely in initial, history and incremental reads', async () => {
    const deep = '{"child":'.repeat(6000) + '0' + '}'.repeat(6000);
    const line = '{"type":"user","message":{"content":[{"type":"tool_result","tool_use_id":"tool","content":' + deep + '}]}}\n';
    const header = jsonl([{ type: 'user', message: { content: 'question' } }, toolCall()]);
    const file = await fixture(header + line);
    const check = (entries: ReturnType<typeof parseJsonlContent>) => {
      const result = entries.find((entry) => entry.type === 'tool-result');
      expect(result).toMatchObject({ outputFormat: 'json', outputTruncated: true });
      if (result?.type !== 'tool-result') throw new Error('Missing result');
      expect(result.output!.length).toBeLessThan(1000);
      expect(() => JSON.stringify(entries)).not.toThrow();
    };
    check((await parseSessionFile(file)).entries);
    const serialize = vi.spyOn(toolOutput, 'getClaudeToolOutput');
    try {
      check((await readClaudeTurn(file)).entries);
      expect(serialize).toHaveBeenCalledTimes(1);
    } finally { serialize.mockRestore(); }
    const incremental = await parseIncremental(file, Buffer.byteLength(header));
    check(incremental.newEntries);
    expect(incremental.newOffset).toBe(Buffer.byteLength(header + line));
  });

  it('omits megabyte media data and retains surrounding text and metadata', () => {
    const content = [
      { type: 'text', text: '# Before' },
      { type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'A'.repeat(2 * 1024 * 1024) } },
      { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: 'B'.repeat(1024 * 1024) } },
      { type: 'resource', resource: { mimeType: 'application/octet-stream', blob: 'C'.repeat(1024 * 1024) } },
      { type: 'text', text: '# After' },
    ];
    const result = parse(content)[1];
    expect(result).toMatchObject({ outputFormat: 'json', outputTruncated: true });
    if (result.type !== 'tool-result') throw new Error('Missing result');
    expect(result.output!.length).toBeLessThan(1000);
    expect(JSON.parse(result.output!)).toMatchObject([
      content[0], { source: { media_type: 'image/png', data: '[omitted]' } },
      { source: { media_type: 'application/pdf', data: '[omitted]' } },
      { resource: { blob: '[omitted]' } }, content[4],
    ]);
  });

  it('bounds node count, escaped output and UTF-16 prefixes', () => {
    for (const content of [Array.from({ length: 100_000 }, () => ({ n: 1 })), { text: '\u0000'.repeat(100_000) }, { ['k'.repeat(100_000)]: true }]) {
      const result = parse(content)[1];
      expect(result).toMatchObject({ outputTruncated: true });
      if (result.type !== 'tool-result') throw new Error('Missing result');
      expect(result.output!.length).toBeLessThanOrEqual(MAX_CLAUDE_OUTPUT_LENGTH);
    }
    const text = 'x'.repeat(MAX_CLAUDE_OUTPUT_LENGTH - 1) + '😀tail';
    expect(parse(text)[1]).toMatchObject({ output: text.slice(0, MAX_CLAUDE_OUTPUT_LENGTH - 1), outputFormat: 'text', outputTruncated: true });
  });

  it('preserves multiline output and the existing command summary', () => {
    const output = '  中文😀\n\tsecond line\n';
    const entries = parse(output);
    expect(entries[0]).toMatchObject({ type: 'tool-call', status: 'success', summary: '$ echo test → 3 lines' });
    expect(entries[1]).toMatchObject({ type: 'tool-result', summary: '3 lines', output });
  });

  it('bounds long output without changing the 100-character summary', () => {
    const output = '中文'.repeat(120_000);
    expect(parse(output)[1]).toMatchObject({ summary: output.slice(0, 100), output: output.slice(0, MAX_CLAUDE_OUTPUT_LENGTH), outputFormat: 'text', outputTruncated: true });
  });

  it('keeps every content block in order, including unknown media and extra fields', () => {
    const content = [
      { type: 'text', text: '# First', annotations: { source: 'test' } },
      { type: 'image', source: { type: 'url', media_type: 'image/png', url: 'https://example.com/image.png' } },
      { type: 'text', text: 'Second\n\n- item' },
    ];
    const result = parse(content)[1];
    expect(result).toMatchObject({ summary: '# First', output: JSON.stringify(content) });
    if (result.type !== 'tool-result') throw new Error('Missing tool result');
    expect(JSON.parse(result.output!)).toEqual(content);
  });

  it.each([null, false, 0, [], { custom: { message: 'unknown' } }].map((content) => ({ content })))('preserves unknown JSON content %j', ({ content }) => {
    expect(parse(content)[1]).toMatchObject({ output: JSON.stringify(content) });
  });

  it('keeps missing and empty content compatible', () => {
    expect(parse()[1]).toMatchObject({ summary: '' });
    expect(parse()[1]).not.toHaveProperty('output');
    expect(parse('')[1]).toMatchObject({ summary: '', output: '' });
  });

  it('retains full error details and failed call status', () => {
    const output = 'Permission denied\n  file: /tmp/private\n';
    const entries = parse(output, true);
    expect(entries[0]).toMatchObject({ status: 'error' });
    expect(entries[1]).toMatchObject({ isError: true, summary: 'error', output });
  });

  it('preserves question answers, task IDs, plan state and search counts', () => {
    const questionResult = { ...toolResult('Long original response'), toolUseResult: { answers: { Choice: 'Chosen option' } } };
    const question = parseJsonlContent(jsonl([toolCall('AskUserQuestion', { questions: [{ question: 'Choice?', options: [] }] }), questionResult]));
    expect(question[0]).toMatchObject({ type: 'ask-user-question', status: 'success', answer: 'Chosen option' });
    expect(question[1]).toMatchObject({ summary: 'Chosen option', output: 'Long original response' });
    const task = parseJsonlContent(jsonl([toolCall('TaskCreate', { subject: 'Work' }), toolResult('Task #42 created successfully')]));
    expect(task[0]).toMatchObject({ type: 'task-progress', taskId: '42' });
    const plan = parseJsonlContent(jsonl([toolCall('ExitPlanMode', { plan: '# Plan' }), toolResult('Approved')]));
    expect(plan[0]).toMatchObject({ type: 'plan', status: 'success', markdown: '# Plan' });
    for (const name of ['Grep', 'Glob']) {
      const search = parseJsonlContent(jsonl([toolCall(name, { pattern: '*.ts' }), toolResult('a.ts\nb.ts')]));
      expect(search[0]).toMatchObject({ summary: expect.stringContaining('→ 2 results') });
    }
  });

  it.each([{}, { Choice: { unknown: true }, Other: null }])('recovers the native question summary for unreadable answers %j', (answers) => {
    const entries = parseJsonlContent(jsonl([
      toolCall('AskUserQuestion', { questions: [{ question: 'Choice', options: [] }] }),
      { ...toolResult('Native answer'), toolUseResult: { answers } },
    ]));
    expect(entries[0]).toMatchObject({ status: 'success', answer: 'Native answer' });
    expect(entries[1]).toMatchObject({ summary: 'Native answer' });
    expect(entries[0]).not.toHaveProperty('questionResult');
  });

  it.each([
    { toolUseResult: { answers: {}, annotations: { Choice: { notes: 'Keep note' } } }, expected: { notes: { Choice: 'Keep note' } } },
    { toolUseResult: { questions: [], response: 'Discuss first' }, expected: { response: 'Discuss first' } },
  ])('preserves question metadata without answers', ({ toolUseResult, expected }) => {
    const entries = parseJsonlContent(jsonl([
      toolCall('AskUserQuestion', { questions: [{ question: 'Choice', options: [] }] }),
      { ...toolResult('Native summary'), toolUseResult },
    ]));
    expect(entries[0]).toMatchObject({ questionResult: expected });
  });

  it('retains child-agent results', () => {
    const entries = parseJsonlContent(jsonl([
      { ...toolCall(), isSidechain: true },
      { ...toolResult('child\nfull output'), isSidechain: true },
    ]));
    expect(entries[0]).toMatchObject({ type: 'agent-group', entries: [
      { type: 'tool-call', status: 'success' },
      { type: 'tool-result', output: 'child\nfull output' },
    ] });
  });

  it('preserves output through initial, paginated and incremental file reads', async () => {
    const file = await fixture([
      { type: 'user', message: { content: 'old turn' } }, toolCall(), toolResult('old\nbody'),
      { type: 'user', message: { content: 'new turn' } }, toolCall(),
    ]);
    const initial = await parseSessionFile(file);
    expect(initial.entries.find((entry) => entry.type === 'tool-result')).toMatchObject({ output: 'old\nbody' });
    const newest = await readClaudeTurn(file);
    const older = await readClaudeTurn(file, newest.startByteOffset);
    expect(older.entries.find((entry) => entry.type === 'tool-result')).toMatchObject({ output: 'old\nbody' });
    const content = [{ type: 'text', text: 'new\ncomplete' }, { type: 'unknown', value: 1 }];
    await fs.appendFile(file, jsonl([toolResult(content)]));
    const update = await parseIncremental(file, newest.readOffset!);
    expect(update.newEntries).toHaveLength(1);
    expect(update.newEntries[0]).toMatchObject({ type: 'tool-result', output: JSON.stringify(content) });
    expect((await readClaudeTurn(file)).entries.find((entry) => entry.type === 'tool-result')).toMatchObject({ output: JSON.stringify(content) });
  });
});
