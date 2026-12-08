import { appendFile, mkdtemp, rm, writeFile } from 'fs/promises';
import os from 'os';
import path from 'path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createCodexInputReceipt } from '@/lib/codex-input-receipt';
import { matchesInputMessage } from '@/lib/input-message-match';
import { UPLOADS_DIR } from '@/lib/uploads-store';
import { createHash } from 'node:crypto';
import { createCodexParser, parseCodexContent, parseCodexPage, readCodexEntriesBefore } from '@/lib/session-parser-codex';

const mocks = vi.hoisted(() => ({
  find: vi.fn(),
  boundPath: vi.fn(),
  status: { workspaceId: 'ws', agentProviderId: 'codex', agentSessionId: 'agent' as string | null },
}));
vi.mock('@/lib/logger', () => ({ createLogger: () => ({ warn: vi.fn() }) }));
vi.mock('@/lib/providers/codex/session-detection', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/lib/providers/codex/session-detection')>(), findCodexSessionById: mocks.find,
}));
vi.mock('@/lib/status-manager', () => ({ getStatusManager: () => ({ getAllForClient: () => ({ tab: mocks.status }), getSessionJsonlPath: mocks.boundPath }) }));

let directory: string;
let file: string;
const target = { workspaceId: 'ws', tabId: 'tab', sessionName: 'terminal', provider: 'codex' as const, agentSessionId: 'agent' };
const message = { id: 'message', text: 'new input', attachments: [] };
const event = (timestamp: number, type: string, extra = {}) => JSON.stringify({ timestamp: new Date(timestamp).toISOString(), type: 'event_msg', payload: { type, ...extra } }) + '\n';

const clipboardPair = (text: string, pictures = ['first']) => {
  const paths = pictures.map((_, index) => `/tmp/codex-clipboard-native${index}.png`);
  const nativeText = [...pictures.map((_, index) => `[Image #${index + 1}]`), text].join(' ').trim();
  const response = JSON.stringify({ timestamp: new Date(2100).toISOString(), type: 'response_item', payload: {
    type: 'message', role: 'user', content: [...pictures.flatMap((picture, index) => [
      { type: 'input_text', text: `<image name=[Image #${index + 1}] path="${paths[index]}">` },
      { type: 'input_image', image_url: `data:image/png;base64,${Buffer.from(picture).toString('base64')}` },
      { type: 'input_text', text: '</image>' },
    ]), { type: 'input_text', text: nativeText }],
  } }) + '\n';
  const completed = event(2200, 'item_completed', { item: { type: 'UserMessage', content: [
    ...paths.map((path) => ({ type: 'local_image', path })), { type: 'text', text: nativeText },
  ] } });
  const attachments = pictures.map((picture, index) => ({
    path: path.join(UPLOADS_DIR, 'ws', 'tab', `${index}.png`), filename: `${index}.png`,
    imageHash: createHash('sha256').update(picture).digest('hex'),
  }));
  return { response, completed, queued: { id: 'clipboard', text, attachments } };
};

beforeEach(async () => {
  directory = await mkdtemp(path.join(os.tmpdir(), 'codex-receipt-'));
  file = path.join(directory, 'rollout.jsonl');
  await writeFile(file, event(1000, 'user_message', { message: 'new input' }));
  mocks.find.mockReset().mockResolvedValue({ sessionId: 'agent', jsonlPath: file });
  mocks.boundPath.mockReset().mockReturnValue(null);
  mocks.status = { workspaceId: 'ws', agentProviderId: 'codex', agentSessionId: 'agent' };
});
afterEach(async () => { await rm(directory, { recursive: true, force: true }); });

describe('Codex input receipt from real incremental JSONL', () => {
  it.each([true, false])('uses the same page-start clipboard evidence for history and init (matching=%s)', async (matching) => {
    const { response, completed, queued } = clipboardPair('history', ['p'.repeat(300_000)]);
    const preceding = matching ? response : response.replace('native0.png', 'different.png');
    const completionOffset = Buffer.byteLength(preceding);
    const nextOffset = completionOffset + Buffer.byteLength(completed);
    const next = event(3000, 'user_message', { message: 'next turn' });
    await writeFile(file, preceding + completed + next);
    const init = await createCodexParser(file).parseTurn(nextOffset);
    const history = await readCodexEntriesBefore(file, nextOffset, 1, nextOffset);
    const expanded = await readCodexEntriesBefore(file, nextOffset, 1);
    const clipboard = { type: 'user-message', text: '[Image #1] history',
      codexClipboardReceipt: matching ? { timestamp: 2100, hashes: [queued.attachments[0].imageHash] } : null };
    for (const page of [init, history, expanded]) {
      expect(page.startByteOffset).toBe(completionOffset);
      expect(page.hasMore).toBe(true);
    }
    expect(init.entries).toMatchObject([clipboard]);
    expect(history.entries).toMatchObject([clipboard]);
    expect(expanded.entries).toMatchObject([clipboard, { text: 'next turn' }]);
  });

  it.each(['查看此图', '', '[Image #1] 是正文'])('confirms a split clipboard pair live, on retry and on timeline init (%s)', async (text) => {
    const { response, completed, queued } = clipboardPair(text);
    const check = createCodexInputReceipt(target, queued, 2000);
    const other = createCodexInputReceipt(target, { ...queued, attachments: [{ ...queued.attachments[0], imageHash: 'other' }] }, 2000);
    await appendFile(file, response.slice(0, 100));
    expect((await check()).received).toBe(false);
    await appendFile(file, response.slice(100));
    expect((await check()).received).toBe(false);
    const completionBytes = Buffer.from(completed);
    const split = text ? completionBytes.indexOf(Buffer.from('图')) : -1;
    const boundary = split >= 0 ? split + 1 : 20;
    await appendFile(file, completionBytes.subarray(0, boundary));
    expect((await check()).received).toBe(false);
    await appendFile(file, completionBytes.subarray(boundary));
    expect((await check()).received).toBe(true);
    expect((await other()).received).toBe(false);
    expect((await createCodexInputReceipt(target, queued, 2000)()).received).toBe(true);
    expect((await createCodexInputReceipt(target, queued, 2150)()).received).toBe(false);
    const turn = await createCodexParser(file).parseTurn();
    const range = await parseCodexPage(file, completed, turn.startByteOffset);
    for (const { entries } of [turn, range]) {
      expect(entries).toHaveLength(1);
      const [entry] = entries;
      expect(entry.type === 'user-message' && matchesInputMessage(entry, queued, 2000)).toBe(true);
      expect(JSON.stringify(entry)).not.toMatch(/data:image|codex-clipboard-/);
    }
  });

  it('requires every clipboard image in order, bound to one completed user message', () => {
    const { response, completed, queued } = clipboardPair('compare', ['first', 'second']);
    const match = (content: string, message = queued) => parseCodexContent(content).some((entry) =>
      entry.type === 'user-message' && matchesInputMessage(entry, message, 2000));
    expect(match(response + completed)).toBe(true);
    expect(match(response + completed, { ...queued, attachments: [...queued.attachments].reverse() })).toBe(false);
    expect(match(response + completed, { ...queued, attachments: queued.attachments.slice(1) })).toBe(false);
    expect(match(completed, { ...queued, text: '[Image #1] [Image #2] compare', attachments: [] })).toBe(false);
    for (const wrong of [
      response.replace('compare', 'another'), response.replace('native1.png', 'unrelated.png'),
      response.replace('Zmlyc3Q=', 'Zmlyc3Q=!'), response.replace('"user"', '"assistant"'),
      response.replace('"role":', '"turn_id":"other-turn","role":'),
      response + event(2150, 'task_complete'), response + event(2150, 'user_message', { message: 'intervening' }),
      response + '{bad json}\n', '',
    ]) expect(match(wrong + completed)).toBe(false);
    const repeated = parseCodexContent(response + completed + completed).at(-1);
    expect(repeated?.type === 'user-message' && matchesInputMessage(repeated, queued, 2000)).toBe(false);
  });

  it('does not confirm a contaminated message merely because it contains the queued text', async () => {
    await appendFile(file, event(2100, 'user_message', { message: `确定${message.text}` }));
    expect(await createCodexInputReceipt(target, message, 2000)()).toEqual({ received: false, completed: false });
  });

  it('confirms a real Codex image record with a generated marker, including a new retry checker', async () => {
    const attachment = { path: path.join(UPLOADS_DIR, 'ws', 'tab', 'image.png'), filename: 'image.png' };
    const imageMessage = { ...message, text: 'describe this', attachments: [attachment] };
    const check = createCodexInputReceipt(target, imageMessage, 2000);
    expect((await check()).received).toBe(false);
    await appendFile(file, event(2100, 'user_message', { message: '[Image #1] describe this', images: [], local_images: [attachment.path] }));
    expect((await check()).received).toBe(true);
    expect((await createCodexInputReceipt(target, imageMessage, 2000)()).received).toBe(true);
  });

  it('finds a late receipt before later terminal turns when rebuilding the checker', async () => {
    await appendFile(file, event(2500, 'user_message', { message: 'new input' }) + event(2600, 'task_complete')
      + event(3000, 'user_message', { message: 'another terminal input' }));
    expect(await createCodexInputReceipt(target, message, 2000)()).toEqual({ received: true, completed: true });
  });

  it('uses a verified bound transcript created more than 30 days ago without date scanning', async () => {
    const now = Date.now();
    await writeFile(file, JSON.stringify({ type: 'session_meta', timestamp: new Date(now - 90 * 86400_000).toISOString(), payload: { id: 'agent' } }) + '\n'
      + event(now, 'user_message', { message: 'new input' }));
    mocks.find.mockResolvedValue(null);
    mocks.boundPath.mockReturnValue(file);
    expect((await createCodexInputReceipt(target, message, now - 1000)()).received).toBe(true);
    expect(mocks.find).not.toHaveBeenCalled();
  });

  it('rejects a bound file whose native session identity differs', async () => {
    await writeFile(file, JSON.stringify({ type: 'session_meta', payload: { id: 'other' } }) + '\n'
      + event(2500, 'user_message', { message: 'new input' }));
    mocks.boundPath.mockReturnValue(file);
    await expect(createCodexInputReceipt(target, message, 2000)()).rejects.toThrow('sessionChanged');
  });

  it('ignores old identical input and unrelated events, then confirms the new actual user message', async () => {
    const check = createCodexInputReceipt(target, message, 2000);
    expect(await check()).toEqual({ received: false, completed: false });
    await appendFile(file, event(2100, 'task_started') + event(2200, 'user_message', { message: 'old draft' }));
    expect(await check()).toEqual({ received: false, completed: false });
    const line = event(2300, 'item_completed', { item: { type: 'UserMessage', content: [{ type: 'text', text: 'new input' }] } });
    await appendFile(file, line.slice(0, 50));
    expect((await check()).received).toBe(false);
    await appendFile(file, line.slice(50));
    expect(await check()).toEqual({ received: true, completed: false });
    await appendFile(file, event(2400, 'task_complete'));
    expect(await check()).toEqual({ received: true, completed: true });
  });

  it('recognizes a late receipt on retry without confusing the previous identical turn', async () => {
    await appendFile(file, event(2500, 'user_message', { message: 'new input' }) + event(2600, 'task_complete'));
    expect(await createCodexInputReceipt(target, message, 2000)()).toEqual({ received: true, completed: true });
  });

  it('rejects session changes even after a parser has been initialized', async () => {
    const check = createCodexInputReceipt(target, message, 2000);
    await check();
    mocks.status.agentSessionId = 'replacement';
    await expect(check()).rejects.toThrow('sessionChanged');
  });

  it('distinguishes unavailable session lookup and missing transcripts from a checked negative', async () => {
    mocks.find.mockResolvedValueOnce(null).mockResolvedValueOnce({ sessionId: 'agent', jsonlPath: path.join(directory, 'missing') });
    const check = createCodexInputReceipt(target, message, 2000);
    expect(await check()).toMatchObject({ received: false, unavailable: true });
    expect(await check()).toMatchObject({ received: false, unavailable: true });
    await appendFile(file, event(2100, 'user_message', { message: 'new input' }));
    expect(await check()).toEqual({ received: true, completed: false });
  });

  it('waits for the first session binding and then rejects another identity', async () => {
    mocks.status.agentSessionId = null;
    const check = createCodexInputReceipt({ ...target, agentSessionId: null }, message, 2000);
    expect((await check()).received).toBe(false);
    mocks.status.agentSessionId = 'agent';
    await appendFile(file, event(2100, 'user_message', { message: 'new input' }));
    expect((await check()).received).toBe(true);
    mocks.status.agentSessionId = 'other';
    await expect(check()).rejects.toThrow('sessionChanged');
  });

  it('matches attachment identity as well as text rather than any next user message', () => {
    const withImage = { ...message, attachments: [{ path: '/home/test/.purplemux/uploads/ws/tab/image 1.png', filename: 'image 1.png' }] };
    const entry = { id: 'actual', type: 'user-message' as const, timestamp: 2100, text: message.text, images: ['/api/uploads/ws/tab/image%201.png'] };
    expect(matchesInputMessage(entry, withImage, 2000)).toBe(true);
    expect(matchesInputMessage({ ...entry, images: ['/api/uploads/other.png'] }, withImage, 2000)).toBe(false);
    expect(matchesInputMessage({ ...entry, text: 'different' }, withImage, 2000)).toBe(false);
  });

  it('confirms non-image files as literal paths without accepting an unrelated file', () => {
    const file = '/home/test/.purplemux/uploads/ws/tab/report 1.pdf';
    const withFile = { ...message, attachments: [{ path: file, filename: 'report 1.pdf' }] };
    const entry = { id: 'actual', type: 'user-message' as const, timestamp: 2100, text: `${file} ${message.text}` };
    expect(matchesInputMessage(entry, withFile, 2000)).toBe(true);
    expect(matchesInputMessage({ ...entry, text: entry.text.replace('report 1', 'other') }, withFile, 2000)).toBe(false);
    expect(matchesInputMessage({ ...entry, text: `${file.replace(' ', '\\ ')} ${message.text}` }, withFile, 2000)).toBe(true);
  });
});
