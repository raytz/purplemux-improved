import { stripVTControlCharacters } from 'node:util';
import stringWidth from 'string-width';
import { isCodexTuiReadyContent } from '@/lib/codex-tui-ready-detector';

const upperRule = /^(?:[╭┌┏])?([─━])\1*(?: [^─━\n]+ \1+)?(?:[╮┐┓])?$/u;
const lowerRule = /^(?:[╰└┗])?([─━])\1*(?:[╯┘┛])?$/u;
const frameCorners: Record<string, string> = { '╭': '╰', '╮': '╯', '┌': '└', '┐': '┘', '┏': '┗', '┓': '┛' };
const stripSides = (line: string) => line.replace(/^[│┃](.*)[│┃]$/u, ' $1');
const footerText = /^(?:(?:← for agents · )?\? for shortcuts\b|(?:Context \d+% used|\d+% context left)\b)| · (?:Context(?: \d+% used)?|Full Access)(?: · |$)/i;
const hasCodexFooter = (rows: string[]) => {
  const end = rows.findLastIndex((line) => line.trim());
  const text = rows.slice(0, end + 1).map((line) => line.trim());
  return text.length > 0 && footerText.test(text[0])
    && text.every((line) => footerText.test(line) || lowerRule.test(line));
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
  row: number, cursor: { x: number; width?: number }, boundary: number,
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
  if (hasCodexFooter(footer)) return 'empty';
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
): InputState => {
  if (!content || !cursor) return 'unknown';
  const lines = stripVTControlCharacters(content).split('\n').map(stripSides);
  if (!isCodexTuiReadyContent(lines.join('\n'))) return 'unknown';
  const row = lines.findLastIndex((line) => /^\s*›(?:\s|$)/.test(line));
  if (row < 0) return 'unknown';
  const marker = /^(\s*)›/.exec(lines[row])!;
  if (cursor.y !== row || cursor.x !== marker[1].length + 2) return 'occupied';
  const visible = withoutDimmedText(content).split('\n').map(stripSides);
  if (visible[row].trim() !== '›') return 'occupied';
  // Attachment/paste chips can be dimmed, but they are still submitted content.
  if (/\[(?:Image #\d+|Pasted[^\]]*)\]/i.test(lines.slice(Math.max(0, row - 1), row + 1).join('\n'))) return 'occupied';
  const upperBorder = lines[row - 1] ?? '';
  const top = upperRule.exec(upperBorder);
  const below = lines.slice(row + 1);
  const boundary = below.findIndex((line) => lowerRule.test(line));
  if (row === 0 && boundary >= 0) return 'unknown';
  if (top) {
    const legacy = boundary < 0 && below[0]?.trim() === '' && hasCodexFooter(below.slice(1))
      && !frameCorners[upperBorder[0]];
    if (!legacy) return readFramedInput(top, lines, visible, row, cursor, boundary);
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
