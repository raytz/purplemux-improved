import { open, realpath } from 'node:fs/promises';
import { createInterface } from 'node:readline';
import { collectAllTabs, parseSessionName, readLayoutFile, resolveLayoutFile } from '@/lib/layout-store';
import { isAllowedJsonlPath, isCodexJsonlPath } from '@/lib/path-validation';
import { getProvider } from '@/lib/providers';
import { INTERRUPT_PREFIX, stripProtocolTags } from '@/lib/session-parser';
import { getTabAgentProviderId } from '@/lib/tab-agent-identity';

const TEXT_LIMIT = 24_000;
const EARLY_RESERVE = 2_000;
const RECENT_COUNT = 5;
const SEPARATOR = '\n\n';

const clip = (text: string, limit: number): string => {
  if (text.length <= limit) return text;
  const prefix = text.slice(0, limit - 1).replace(/[\uD800-\uDBFF]$/, '');
  return `${prefix}…`;
};

const textBlocks = (content: unknown): string[] => Array.isArray(content)
  ? content.flatMap((block) => block?.type === 'text' && typeof block.text === 'string' ? [block.text] : [])
  : [];

const humanText = (line: string, codex: boolean): string => {
  let record;
  try { record = JSON.parse(line); } catch { return ''; }
  if (codex) {
    if (record?.type !== 'event_msg') return '';
    const event = record.payload;
    const text = event?.type === 'user_message' && typeof event.message === 'string' ? event.message.trim()
      : event?.type === 'item_completed' && event.item?.type === 'UserMessage'
        ? textBlocks(event.item.content).join('\n').trim() : '';
    return /^(?:<environment_context>|<user_instructions>|# AGENTS\.md instructions for )/.test(text) ? '' : text;
  }
  if (record?.type !== 'user' || record.isMeta || record.isSidechain || record.isCompactSummary || record.isSynthetic
    || record.sourceToolAssistantUUID || (record.message?.role && record.message.role !== 'user')) return '';
  const content = record.message?.content;
  const parts = typeof content === 'string' ? [content] : textBlocks(content);
  return parts.map(stripProtocolTags).filter((text) => text && !text.startsWith(INTERRUPT_PREFIX)
    && !/^<(?:task-notification|teammate-message)\b/.test(text)).join('\n');
};

export const readCommitConversation = async (file: string, codex: boolean): Promise<string> => {
  const recent: string[] = [];
  let early = '';
  const handle = await open(file, 'r');
  try {
    const { size } = await handle.stat();
    if (!size) return '';
    const stream = handle.createReadStream({ end: size - 1 });
    const lines = createInterface({ input: stream, crlfDelay: Infinity });
    for await (const line of lines) {
      const text = humanText(line, codex);
      if (!text) continue;
      recent.push(clip(text, TEXT_LIMIT));
      if (recent.length > RECENT_COUNT) {
        const older = recent.shift()!;
        if (early.length < TEXT_LIMIT || !early.endsWith('…')) {
          early = clip(early ? early + SEPARATOR + older : older, TEXT_LIMIT);
        }
      }
    }
  } finally {
    await handle.close();
  }

  let remaining = TEXT_LIMIT - SEPARATOR.length * Math.max(0, recent.length - (early ? 0 : 1));
  const recentSize = recent.reduce((sum, text) => sum + text.length, 0);
  const reserve = Math.min(early.length, recentSize < remaining ? remaining - recentSize : EARLY_RESERVE);
  remaining -= reserve;
  const byLength = recent.map((text, index) => ({ text, index })).sort((left, right) => left.text.length - right.text.length);
  for (const [position, { text, index }] of byLength.entries()) {
    recent[index] = clip(text, Math.floor(remaining / (byLength.length - position)));
    remaining -= recent[index].length;
  }
  return [clip(early, reserve + remaining), ...recent].filter(Boolean).join(SEPARATOR);
};

export const getCommitConversation = async (session: string): Promise<string> => {
  const parsed = parseSessionName(session);
  if (!parsed || !/^ws-[\w-]+$/.test(parsed.wsId)) return '';
  const layout = await readLayoutFile(resolveLayoutFile(parsed.wsId));
  const tab = layout && collectAllTabs(layout.root).find((item) => item.sessionName === session);
  if (!tab) return '';
  const providerId = getTabAgentProviderId(tab);
  if (providerId !== 'codex' && providerId !== 'claude') return '';
  const provider = getProvider(providerId);
  if (!provider) return '';
  const file = provider.readJsonlPath(tab);
  const id = provider.readSessionId(tab);
  if (!file || !id || !isAllowedJsonlPath(file)) return '';
  const resolved = await realpath(file);
  if (!isAllowedJsonlPath(resolved) || isCodexJsonlPath(resolved) !== (providerId === 'codex')
    || provider.sessionIdFromJsonlPath(resolved) !== id) return '';
  return readCommitConversation(resolved, providerId === 'codex');
};
