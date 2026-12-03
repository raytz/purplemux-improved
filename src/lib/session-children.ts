import fs from 'fs/promises';
import path from 'path';
import { listCodexSessions } from '@/lib/codex-session-list';
import { cwdToProjectPath } from '@/lib/session-list';
import { readHiddenSessions, sessionHistoryKey } from '@/lib/hidden-sessions';
import { getWorkspaces } from '@/lib/workspace-store';
import { isClaudeRootTranscript, isCodexJsonlPath } from '@/lib/path-validation';
import { readCodexSessionMeta } from '@/lib/providers/codex/session-detection';

export interface ISessionChild {
  id: string;
  label: string;
  jsonlPath: string;
  updatedAt: number;
  finished?: boolean;
}

export const validParentId = (id: string) => /^[a-zA-Z0-9_-]{1,128}$/.test(id);

const readAgentDirectory = async (dir: string): Promise<ISessionChild[]> => {
  try {
    const files = await fs.readdir(dir, { withFileTypes: true });
    const regularFiles = new Set(files.filter(file => file.isFile()).map(file => file.name));
    const children = await Promise.all(files.map(async (file) => {
      const match = /^agent-([\w-]+)\.jsonl$/.exec(file.name);
      if (!file.isFile() || !match) return null;
      const id = match[1];
      const jsonlPath = path.join(dir, file.name);
      const stat = await fs.lstat(jsonlPath).catch((error: NodeJS.ErrnoException) => {
        if (error.code === 'ENOENT') return null;
        throw error;
      });
      if (!stat?.isFile()) return null;
      const metaName = `agent-${id}.meta.json`;
      let label = id;
      let finished: boolean | undefined;
      if (regularFiles.has(metaName)) {
        try {
          const meta = JSON.parse(await fs.readFile(path.join(dir, metaName), 'utf8'));
          label = [meta.description, meta.agentType].find(value => typeof value === 'string' && value.trim()) ?? id;
          if (meta.finished === true) finished = true;
        } catch { /* Metadata may still be writing. */ }
      }
      return { id, label, finished, jsonlPath, updatedAt: stat.mtimeMs };
    }));
    return children.flatMap(child => child ? [child] : []);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw error;
  }
};

export const listClaudeChildren = async (project: string, parentId: string): Promise<ISessionChild[]> => {
  if (!validParentId(parentId)) throw new Error('invalid-session-id');
  const dir = path.join(project, parentId, 'subagents');
  try {
    if ((await fs.lstat(project)).isSymbolicLink() ||
        await fs.realpath(dir) !== path.join(await fs.realpath(project), parentId, 'subagents')) return [];
    const children = await readAgentDirectory(dir);
    const workflows = path.join(dir, 'workflows');
    if (await fs.realpath(workflows).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== 'ENOENT') throw error;
      return null;
    }) === path.join(await fs.realpath(dir), 'workflows')) {
      const folders = await fs.readdir(workflows, { withFileTypes: true });
      for (const folder of folders.filter(entry => entry.isDirectory())) {
        children.push(...await readAgentDirectory(path.join(workflows, folder.name)));
      }
    }
    return children.sort((left, right) => right.updatedAt - left.updatedAt);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw error;
  }
};

export const listSessionChildren = async (provider: 'claude' | 'codex', cwd: string, parentId: string, transcript?: string) => {
  const [nativeHidden, { sessionWorkflow }] = await Promise.all([readHiddenSessions(), getWorkspaces({ strict: true })]);
  const hidden = new Set([...nativeHidden, ...(sessionWorkflow?.deleted ?? [])]);
  if (hidden.has(sessionHistoryKey(provider, parentId))) return [];
  if (provider === 'claude') {
    if (transcript && !isClaudeRootTranscript(transcript, parentId)) throw new Error('invalid-parent-transcript');
    return listClaudeChildren(transcript ? path.dirname(path.resolve(transcript)) : cwdToProjectPath(cwd), parentId);
  }
  if (transcript) {
    if (!isCodexJsonlPath(transcript) || await fs.realpath(transcript) !== path.resolve(transcript)) throw new Error('invalid-parent-transcript');
    const meta = await readCodexSessionMeta(transcript);
    if (!meta?.cwd || meta.sessionId !== parentId) throw new Error('invalid-parent-transcript');
    cwd = meta.cwd;
  }
  const { sessions } = await listCodexSessions({ cwd, includeChildren: true, childrenOnly: true });
  const byParent = new Map<string, ISessionChild[]>();
  for (const session of sessions) {
    if (!session.child?.parentId || hidden.has(sessionHistoryKey('codex', session.sessionId))) continue;
    const siblings = byParent.get(session.child.parentId) ?? [];
    siblings.push({ id: session.sessionId, label: session.child.label || session.sessionId,
      jsonlPath: session.jsonlPath, updatedAt: session.lastActivityAt });
    byParent.set(session.child.parentId, siblings);
  }
  const descendants: ISessionChild[] = [];
  const visited = new Set([parentId]);
  for (const id of visited) {
    for (const child of byParent.get(id) ?? []) {
      if (visited.has(child.id)) continue;
      visited.add(child.id);
      descendants.push(child);
    }
  }
  return descendants.sort((left, right) => right.updatedAt - left.updatedAt);
};
