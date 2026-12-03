import path from 'path';
import os from 'os';
import { realpath } from 'node:fs/promises';

const CLAUDE_PROJECTS_DIR = path.join(os.homedir(), '.claude', 'projects');
const CODEX_SESSIONS_DIR = path.join(os.homedir(), '.codex', 'sessions');

export const isClaudeRootTranscript = (filePath: string, sessionId: string): boolean => {
  const [project, file, ...rest] = path.relative(CLAUDE_PROJECTS_DIR, filePath).split(path.sep);
  return path.isAbsolute(filePath) && !!project && project !== '..' && file === `${sessionId}.jsonl` && !rest.length;
};

export const resolveProviderJsonlPath = async (file: string, provider: 'claude' | 'codex'): Promise<string | null> => {
  const root = provider === 'codex' ? CODEX_SESSIONS_DIR : CLAUDE_PROJECTS_DIR;
  if (!path.resolve(file).startsWith(root + path.sep) || !file.endsWith('.jsonl')) return null;
  const [physicalRoot, resolved] = await Promise.all([realpath(root), realpath(file)]);
  return resolved.startsWith(physicalRoot + path.sep) && resolved.endsWith('.jsonl') ? resolved : null;
};

export const isCodexJsonlPath = (filePath: string): boolean => {
  const resolved = path.resolve(filePath);
  return resolved.startsWith(CODEX_SESSIONS_DIR + path.sep) && resolved.endsWith('.jsonl');
};

export const isAllowedJsonlPath = (filePath: string): boolean => {
  const resolved = path.resolve(filePath);
  if (!resolved.endsWith('.jsonl')) return false;
  return (
    resolved.startsWith(CLAUDE_PROJECTS_DIR + path.sep) ||
    resolved.startsWith(CODEX_SESSIONS_DIR + path.sep)
  );
};
