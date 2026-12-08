import { stripVTControlCharacters } from 'node:util';
import stringWidth from 'string-width';
import { isCodexTuiReadyContent } from '@/lib/codex-tui-ready-detector';

const upperRule = /^(?:[╭┌┏])?([─━])\1*(?: [^─━\n]+ \1+)?(?:[╮┐┓])?$/u;
const lowerRule = /^(?:[╰└┗])?([─━])\1*(?:[╯┘┛])?$/u;
const frameCorners: Record<string, string> = { '╭': '╰', '╮': '╯', '┌': '└', '┐': '┘', '┏': '┗', '┓': '┛' };
const stripSides = (line: string) => line.replace(/^[│┃](.*)[│┃]$/u, ' $1');
const footerText = /^(?:(?:← for agents · )?\? for shortcuts\b|(?:Context \d+% (?:used|left)|\d+% context left)(?: · |$))| · (?:Context(?: \d+% (?:used|left))?|Full Access)(?: · |$)/i;
const statusRightPadding = 2;
const isWrappedStatusRow = (previous: string, current: string, width: number) => {
  const firstWord = /^  (\S+)/u.exec(current)?.[1];
  if (!firstWord || !/^  \S/u.test(previous)) return false;
  if (footerText.test(previous.trim()) && footerText.test(current.trim())) return false;
  if ([previous, current].some((line) => lowerRule.test(line.trim()) || line.includes('? for shortcuts'))) return false;
  return stringWidth(previous.trimEnd()) + 1 + stringWidth(firstWord) > width - statusRightPadding;
};

const statusField = /^(?:Full Access|Context(?: \d+% (?:used|left))?|\d+% context left|never|on-request|on-failure|untrusted|\d+(?:\.\d+)?[KMB]? used)$/i;

const matchesPaneTitle = (wrapped: string, paneTitle: string) => {
  let remaining = paneTitle.trim();
  for (const part of wrapped.split('\n')) {
    remaining = remaining.trimStart();
    if (!part || !remaining.startsWith(part)) return false;
    remaining = remaining.slice(part.length);
  }
  return remaining === '' || (remaining.startsWith(' | ') && remaining.lastIndexOf(' | ') === 0);
};

const isFooterRow = (line: string, paneTitle: string) => {
  if (lowerRule.test(line)) return true;
  const startsWithContext = /^(?:Context\b|\d+% context\b)/i.test(line);
  const startsWithStatus = /^(?:Context \d+% (?:used|left)|\d+% context left)(?: · |$)/i.test(line);
  if (startsWithContext && !startsWithStatus) return false;
  if (!footerText.test(line)) return false;
  if (!startsWithStatus) return true;
  const fields = line.split(/\s·\s/u);
  const titleIndex = fields.findIndex((field) => !statusField.test(field));
  return titleIndex < 0 || matchesPaneTitle(fields.slice(titleIndex).join(' · '), paneTitle);
};

const isWrappedStatus = (rows: string[], paneTitle: string) => {
  const joined = rows.join('\n');
  if (!footerText.test(rows.join(' '))) return false;
  const fields = joined.split(/\s·\s/u);
  const firstStatus = fields.findIndex((field) => statusField.test(field.replaceAll('\n', ' ')));
  if (firstStatus < 0) return false;
  const prefix = fields.slice(0, firstStatus).join(' · ');
  if (prefix && !rows[0].startsWith(`${prefix} · `)) return false;
  for (let index = firstStatus; index < fields.length; index++) {
    if (!statusField.test(fields[index].replaceAll('\n', ' '))) {
      return matchesPaneTitle(fields.slice(index).join(' · '), paneTitle);
    }
  }
  return true;
};

const hasCodexFooter = (rows: string[], width?: number, paneTitle = '') => {
  const end = rows.findLastIndex((line) => line.trim());
  if (end < 0 || lowerRule.test(rows[0].trim())) return false;
  const groups: string[][] = [];
  for (let index = 0; index <= end; index++) {
    const line = rows[index].trim();
    if (width !== undefined && index > 0 && isWrappedStatusRow(rows[index - 1], rows[index], width)) {
      groups[groups.length - 1].push(line);
    } else {
      groups.push([line]);
    }
  }
  return groups.every((group) => group.every((line) => isFooterRow(line, paneTitle))
    || (group.length > 1 && isWrappedStatus(group, paneTitle)));
};
const placeholders = [
  'Ask Codex to do anything', 'Explain this codebase', 'Summarize recent commits',
  'Find and fix a bug in @filename', 'Write tests for @filename', 'Implement {feature}',
  'Improve documentation in @filename', 'Explain this code in @filename',
];

const isPlaceholder = (fragments: string[], columns?: number) => {
  if (fragments.some((part) => !part)) return fragments.length === 1 && !fragments[0];
  if (columns !== undefined && fragments.some((part, index) => index > 0
    && fragments[index - 1].length + 1 + part.split(' ', 1)[0].length <= columns)) return false;
  return placeholders.some((hint) => {
    let remaining = hint;
    for (const part of fragments) {
      if (!remaining.startsWith(part)) return false;
      remaining = remaining.slice(part.length).trimStart();
    }
    return !remaining;
  });
};

type InputState = 'empty' | 'occupied' | 'unknown';

const readFramedInput = (
  top: RegExpExecArray, lines: string[], visible: string[],
  row: number, cursor: { x: number; width?: number }, boundary: number, paneTitle: string,
): InputState => {
  const first = lines[row].slice(cursor.x).trim();
  if (boundary < 0) return first && !isPlaceholder([first]) ? 'occupied' : 'unknown';
  const bottomRow = row + 1 + boundary;
  const fragments = [first, ...lines.slice(row + 1, bottomRow).map((line) => line.trim())];
  const upper = top[0];
  const columns = cursor.width === undefined ? undefined : cursor.width - cursor.x - Number(Boolean(frameCorners[upper[0]]));
  if (!isPlaceholder(fragments, columns) || visible.slice(row + 1, bottomRow).some((line) => line.trim())) return 'occupied';
  const bottom = lines[bottomRow];
  if (stringWidth(upper) !== cursor.width || stringWidth(bottom) !== cursor.width
    || lowerRule.exec(bottom)?.[1] !== top[1]
    || (frameCorners[upper[0]] ?? top[1]) !== bottom[0]
    || (frameCorners[upper.at(-1)!] ?? top[1]) !== bottom.at(-1)) return 'unknown';
  const footer = lines.slice(bottomRow + 1);
  if (footer.includes(bottom)) return 'occupied';
  if (hasCodexFooter(footer, cursor.width, paneTitle)) return 'empty';
  return footer.some((line) => lowerRule.test(line)) ? 'occupied' : 'unknown';
};

// tmux preserves SGR attributes with capture-pane -e; Codex renders placeholders dimmed.
const withoutDimmedText = (content: string): string => {
  const sgr = new RegExp(`${String.fromCharCode(27)}\\[([0-9;:]*)m`, 'g');
  let dimmed = false;
  let offset = 0;
  let result = '';
  for (const match of content.matchAll(sgr)) {
    const text = content.slice(offset, match.index);
    result += dimmed ? text.replace(/[^\n]/g, ' ') : text;
    const codes = match[1].split(';');
    for (let index = 0; index < codes.length; index++) {
      const code = Number(codes[index]);
      if (code === 0 || code === 22) dimmed = false;
      if (code === 2) dimmed = true;
      // RGB/indexed color components are not independent SGR attributes.
      if (code === 38 || code === 48 || code === 58) index += codes[index + 1] === '2' ? 4 : 2;
    }
    offset = match.index + match[0].length;
  }
  const tail = content.slice(offset);
  return stripVTControlCharacters(result + (dimmed ? tail.replace(/[^\n]/g, ' ') : tail));
};

export const readCodexInputState = (
  content: string | null,
  cursor: { x: number; y: number; width?: number } | null,
  paneTitle = '',
): InputState => {
  if (!content || !cursor) return 'unknown';
  const lines = stripVTControlCharacters(content).split('\n').map(stripSides);
  const row = lines.findLastIndex((line) => /^\s*›(?:\s|$)/.test(line));
  if (row < 0) return 'unknown';
  const upperBorder = lines[row - 1] ?? '';
  const top = upperRule.exec(upperBorder);
  const below = lines.slice(row + 1);
  const boundary = below.findIndex((line) => lowerRule.test(line));
  const framedCursorRow = top && boundary >= 0 && cursor.y === row ? row : undefined;
  if (!isCodexTuiReadyContent(lines.join('\n'), framedCursorRow)) return 'unknown';
  const marker = /^(\s*)›/.exec(lines[row])!;
  if (cursor.y !== row || cursor.x !== marker[1].length + 2) return 'occupied';
  const visible = withoutDimmedText(content).split('\n').map(stripSides);
  if (visible[row].trim() !== '›') return 'occupied';
  // Attachment/paste chips can be dimmed, but they are still submitted content.
  if (/\[(?:Image #\d+|Pasted[^\]]*)\]/i.test(lines.slice(Math.max(0, row - 1), row + 1).join('\n'))) return 'occupied';
  if (row === 0 && boundary >= 0) return 'unknown';
  if (top) {
    const legacy = boundary < 0 && cursor.width !== undefined && stringWidth(upperBorder) === cursor.width
      && below[0]?.trim() === '' && hasCodexFooter(below.slice(1))
      && !frameCorners[upperBorder[0]];
    if (!legacy) return readFramedInput(top, lines, visible, row, cursor, boundary, paneTitle);
  }
  if (!isPlaceholder([lines[row].slice(cursor.x).trim()])) return 'occupied';
  let footerEnd = lines.length;
  while (footerEnd > row + 1 && !lines[footerEnd - 1].trim()) footerEnd -= 1;
  let footerStart = footerEnd;
  while (footerStart > row + 1 && lines[footerStart - 1].trim()) footerStart -= 1;
  // Codex separates the trailing footer block from the composer with one blank row.
  // Locate it from the bottom so blank draft lines cannot hide later input.
  if (footerEnd > row + 1 && footerStart !== row + 2) return 'occupied';
  return 'empty';
};
