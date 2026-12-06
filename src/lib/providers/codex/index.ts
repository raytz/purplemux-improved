import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import { randomUUID } from 'node:crypto';
import { defaultShell, type IShellStartup } from '@/lib/shell-env';
import { getDangerouslySkipPermissions } from '@/lib/config-store';
import { createLogger } from '@/lib/logger';
import { buildCodexHookFlags } from '@/lib/providers/codex/hook-config';
import { runCodexPreflight } from '@/lib/providers/codex/preflight';
import { CODEX_LAUNCHER_SCRIPT } from '@/lib/providers/codex/launcher-path';
import { getCodexPromptPath, toTomlBasicString, writeCodexPromptFile } from '@/lib/providers/codex/prompt';
import { readCodexRuntimeSnapshot } from '@/lib/providers/codex/runtime-snapshot';
import { readCodexSessionHistoryStats } from '@/lib/providers/codex/session-history-stats';
import {
  detectActiveSession as detectCodexSession,
  isCodexRunning,
  watchSessionsDir,
} from '@/lib/providers/codex/session-detection';
import type { IAgentPreflight, IAgentProvider } from '@/lib/providers/types';
import type { IAgentState, ITab } from '@/types/terminal';

const log = createLogger('codex-provider');

export const CODEX_PROVIDER_ID = 'codex';
const PURPLEMUX_DIR = path.join(os.homedir(), '.purplemux');

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const isValidCodexSessionId = (id: unknown): id is string =>
  typeof id === 'string' && UUID_RE.test(id);

type TAgentField = 'sessionId' | 'jsonlPath' | 'summary';

const ensureAgentState = (tab: ITab): IAgentState => {
  if (tab.agentState?.providerId === CODEX_PROVIDER_ID) return tab.agentState;
  const seeded: IAgentState = {
    providerId: CODEX_PROVIDER_ID,
    sessionId: null,
    jsonlPath: null,
    summary: null,
  };
  tab.agentState = seeded;
  return seeded;
};

const readField = (tab: ITab, field: TAgentField): string | null => {
  if (tab.agentState?.providerId !== CODEX_PROVIDER_ID) return null;
  return tab.agentState[field] ?? null;
};

const writeField = (tab: ITab, field: TAgentField, value: string | null | undefined) => {
  ensureAgentState(tab)[field] = value ?? null;
};

const sessionIdFromJsonlPath = (jsonlPath: string | null | undefined): string | null => {
  if (!jsonlPath) return null;
  const filename = path.basename(jsonlPath, '.jsonl');
  const match = filename.match(/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i);
  return match ? match[1] : null;
};

const parsePaneTitle = (_paneTitle: string | null): string | null => null;

const checkCodexLogin = async (): Promise<boolean> => {
  try {
    await fs.access(path.join(os.homedir(), '.codex', 'auth.json'));
    return true;
  } catch {
    return false;
  }
};

const codexAgentPreflight = async (): Promise<IAgentPreflight> => {
  const status = await runCodexPreflight();
  const loggedIn = status.installed ? await checkCodexLogin() : false;
  return {
    installed: status.installed,
    version: status.version,
    binaryPath: status.binaryPath,
    loggedIn,
  };
};

const buildDeveloperInstructionsArgs = async (workspaceId: string): Promise<string[]> => {
  const promptPath = getCodexPromptPath(workspaceId);
  let content: string;
  try {
    content = await fs.readFile(promptPath, 'utf-8');
  } catch (err) {
    log.error({ err: err instanceof Error ? err.message : err, promptPath }, 'codex-prompt read failed');
    return [];
  }
  const arg = `developer_instructions=${toTomlBasicString(content)}`;
  return ['-c', arg];
};

const shellSingleQuote = (value: string): string => `'${value.replace(/'/g, `'\\''`)}'`;

export const CODEX_LAUNCHER_SCRIPT_CONTENT = `#!/usr/bin/env node
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn, execFileSync } = require('node:child_process');

const baseDir = path.join(os.homedir(), '.purplemux');

const readTrim = (filePath) => {
  try {
    return fs.readFileSync(filePath, 'utf8').trim();
  } catch {
    return '';
  }
};

const parseArgs = (argv) => {
  const result = { workspaceId: null, resumeSessionId: null };
  for (let i = 0; i < argv.length; i += 1) {
    const item = argv[i];
    const next = argv[i + 1];
    if (item === '--workspace-id' && next) {
      result.workspaceId = next;
      i += 1;
    } else if (item.startsWith('--workspace-id=')) {
      result.workspaceId = item.slice('--workspace-id='.length);
    } else if (item === '--resume-session-id' && next) {
      result.resumeSessionId = next;
      i += 1;
    } else if (item.startsWith('--resume-session-id=')) {
      result.resumeSessionId = item.slice('--resume-session-id='.length);
    }
  }
  return result;
};

class RetryableLaunchError extends Error {}

const fetchArgsOnce = async (payload, signal) => {
  const port = readTrim(path.join(baseDir, 'port'));
  if (!port) throw new RetryableLaunchError('purplemux port file is missing');
  const token = readTrim(path.join(baseDir, 'cli-token'));
  // 子路径部署时接口路径要带前缀（服务端启动时写入本文件），否则 404。
  const base = readTrim(path.join(baseDir, 'base-path'));
  const headers = { 'content-type': 'application/json' };
  if (token) headers['x-pmux-token'] = token;
  const res = await fetch(\`http://127.0.0.1:\${port}\${base}/api/codex/launch-args\`, {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
    signal,
  }).catch((err) => { throw new RetryableLaunchError(err.message || String(err)); });
  if (!res.ok) {
    if ([502, 503, 504].includes(res.status)) {
      await res.body?.cancel().catch(() => {});
      throw new RetryableLaunchError(\`failed to get Codex launch args: HTTP \${res.status}\`);
    }
    const message = await res.text().catch(() => '');
    throw new Error(\`failed to get Codex launch args: HTTP \${res.status} \${message}\`.trim());
  }
  const data = await res.json().catch((err) => {
    if (err.name === 'SyntaxError') throw new Error('invalid Codex launch args response');
    throw new RetryableLaunchError(err.message || String(err));
  });
  if (!data || typeof data !== 'object') throw new Error('invalid Codex launch args response');
  if (!Array.isArray(data.args) || data.args.some((arg) => typeof arg !== 'string')) {
    throw new Error('invalid Codex launch args response');
  }
  const env = data.env ?? {};
  if (typeof env !== 'object' || Array.isArray(env) ||
      Object.entries(env).some(([key, value]) =>
        !/^[A-Za-z_][A-Za-z0-9_]*$/.test(key) || typeof value !== 'string' || value.includes('\\0'))) {
    throw new Error('invalid Codex environment response');
  }
  return { args: data.args, env };
};

const fetchArgs = async (payload) => {
  if (typeof fetch !== 'function') {
    throw new Error('Node.js 20+ is required to launch Codex from purplemux');
  }
  const timeoutMs = 60000;
  const deadline = Date.now() + timeoutMs;
  while (true) {
    const controller = new AbortController();
    // Development API compilation shares this budget with retries and response-body reads.
    const timer = setTimeout(() => controller.abort(new Error(
      \`Timed out after \${timeoutMs / 1000}s waiting for purplemux /api/codex/launch-args; check the purplemux server and development compilation logs.\`,
    )), Math.max(0, deadline - Date.now()));
    try {
      return await fetchArgsOnce(payload, controller.signal);
    } catch (err) {
      if (controller.signal.aborted) throw controller.signal.reason;
      if (!(err instanceof RetryableLaunchError) || Date.now() >= deadline) throw err;
      await new Promise((resolve) => setTimeout(resolve, Math.min(500, deadline - Date.now())));
      if (Date.now() >= deadline) throw err;
    } finally {
      clearTimeout(timer);
    }
  }
};

const main = async () => {
  const argv = process.argv.slice(2);
  const shimDir = path.join(baseDir, 'codex-bin');
  const shellLaunch = argv[0] === '--shell-launch';
  const userArgs = shellLaunch ? argv.slice(1) : [];
  const infoFlags = ['-h', '--help', '-V', '--version'];
  const infoOnly = userArgs.some(arg => infoFlags.includes(arg)) &&
    userArgs.every(arg => infoFlags.includes(arg) || arg === '--no-daemon');
  const { args, env } = infoOnly ? { args: [], env: {} } :
    await fetchArgs(shellLaunch ? { hooksOnly: true } : parseArgs(argv));
  args.push(...userArgs);
  const childEnv = { ...process.env, ...env };
  if (childEnv.PATH) {
    const canonical = (dir) => {
      try { return fs.realpathSync(dir || '.'); } catch { return dir; }
    };
    const shimPath = canonical(shimDir);
    childEnv.PATH = childEnv.PATH.split(':').filter(dir => canonical(dir) !== shimPath).join(':');
  }
  // Our config overrides require embedded mode; select it explicitly to avoid a fallback warning.
  // If a token before "--" is ambiguous, leave it to the native parser.
  const separator = userArgs.indexOf('--');
  const options = separator < 0 ? userArgs : userArgs.slice(0, separator);
  if (!infoOnly && !options.includes('--no-daemon')) {
    try {
      const help = execFileSync('codex', ['--help'], {
        encoding: 'utf8', timeout: 5000, stdio: ['ignore', 'pipe', 'ignore'], env: childEnv,
      });
      if (help.includes('--no-daemon')) args.unshift('--no-daemon');
    } catch {
      // A failed capability probe must not prevent launching Codex.
    }
  }
  const child = spawn('codex', args, { stdio: 'inherit', env: childEnv });
  child.on('exit', (code, signal) => {
    if (signal) {
      process.kill(process.pid, signal);
      setTimeout(() => process.exit(1), 100);
      return;
    }
    process.exit(code ?? 1);
  });
  child.on('error', (err) => {
    console.error(err.message || String(err));
    process.exit(1);
  });
};

main().catch((err) => {
  console.error(err && err.message ? err.message : String(err));
  process.exit(1);
});
`;

const installStartupFile = async (file: string, content: string): Promise<void> => {
  await fs.mkdir(path.dirname(file), { recursive: true, mode: 0o700 });
  try {
    if (await fs.readFile(file, 'utf8') === content) {
      await fs.chmod(file, 0o700);
      return;
    }
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err;
  }
  const temp = `${file}.${randomUUID()}`;
  await fs.writeFile(temp, content, { mode: 0o700 });
  await fs.rename(temp, file);
};

const ensureCodexLauncherScript = async (): Promise<string> => {
  await installStartupFile(CODEX_LAUNCHER_SCRIPT, CODEX_LAUNCHER_SCRIPT_CONTENT);
  return CODEX_LAUNCHER_SCRIPT;
};

export const buildCodexRuntimeArgs = async (workspaceId: string | undefined, resumeSessionId?: string): Promise<string[]> => {
  if (resumeSessionId && !isValidCodexSessionId(resumeSessionId)) {
    throw new Error(`Invalid codex session ID format: ${resumeSessionId}`);
  }
  const skipPerms = await getDangerouslySkipPermissions();
  const { args: hookArgs } = await buildCodexHookFlags();
  const devInstrArgs = workspaceId ? await buildDeveloperInstructionsArgs(workspaceId) : [];

  const parts: string[] = [];
  if (resumeSessionId) parts.push('resume', resumeSessionId);
  parts.push('-c', 'check_for_update_on_startup=false');
  parts.push(...hookArgs);
  parts.push(...devInstrArgs);
  if (skipPerms) parts.push('--yolo');
  return parts;
};

export const buildCodexShellSetup = async (): Promise<IShellStartup> => {
  const bin = path.join(PURPLEMUX_DIR, 'codex-bin');
  const launcher = await ensureCodexLauncherScript();
  await installStartupFile(path.join(bin, 'codex'), `#!/bin/sh\nexec node ${shellSingleQuote(launcher)} --shell-launch "$@"\n`);
  switch (path.basename(defaultShell())) {
    case 'fish':
      return { args: ['-C', 'set -gx PATH "$HOME/.purplemux/codex-bin" $PATH'] };
    case 'bash':
      return { env: { PROMPT_COMMAND: 'if [[ -z ${__pmux_codex_ready-} ]]; then export -n PROMPT_COMMAND; export PATH="$HOME/.purplemux/codex-bin:$PATH"; __pmux_codex_ready=1; fi' } };
    case 'zsh': {
      const dir = path.join(PURPLEMUX_DIR, 'codex-zsh');
      // Hand the rest of login back to the user's dotfiles, including any ZDOTDIR they set.
      await installStartupFile(path.join(dir, '.zshenv'), `unset ZDOTDIR
[[ ! -r "$HOME/.zshenv" ]] || source "$HOME/.zshenv"
_purplemux_codex_path() {
  path=("$HOME/.purplemux/codex-bin" $path)
  precmd_functions=(\${precmd_functions:#_purplemux_codex_path})
  unfunction _purplemux_codex_path
}
precmd_functions+=(_purplemux_codex_path)
`);
      return { env: { ZDOTDIR: dir } };
    }
    default:
      return {};
  }
};

const composeLaunchCommand = async (workspaceId: string | undefined, resumeSessionId?: string): Promise<string> => {
  const scriptPath = await ensureCodexLauncherScript();
  const parts = ['node', shellSingleQuote(scriptPath)];
  if (workspaceId) parts.push('--workspace-id', shellSingleQuote(workspaceId));
  if (resumeSessionId) parts.push('--resume-session-id', shellSingleQuote(resumeSessionId));
  return parts.join(' ');
};

export const codexProvider: IAgentProvider = {
  id: CODEX_PROVIDER_ID,
  displayName: 'Codex',
  panelType: 'codex-cli',

  matchesProcess: (commandName, args) => {
    if (commandName === 'codex') return true;
    if (commandName === 'node' && args?.some((a) => a.endsWith('codex.js'))) return true;
    return false;
  },
  isValidSessionId: isValidCodexSessionId,

  detectActiveSession: (panePid, childPids, options) => detectCodexSession(panePid, childPids, options),
  isAgentRunning: (panePid, childPids) => isCodexRunning(panePid, childPids),
  watchSessions: (panePid, onChange, options) => watchSessionsDir(panePid, onChange, options),

  buildLaunchCommand: ({ workspaceId }) =>
    composeLaunchCommand(workspaceId ?? undefined),
  buildResumeCommand: (sessionId, { workspaceId }) => {
    if (!isValidCodexSessionId(sessionId)) {
      throw new Error(`Invalid codex session ID format: ${sessionId}`);
    }
    return composeLaunchCommand(workspaceId ?? undefined, sessionId);
  },

  readSessionId: (tab) => readField(tab, 'sessionId'),
  writeSessionId: (tab, sessionId) => writeField(tab, 'sessionId', sessionId),
  readJsonlPath: (tab) => readField(tab, 'jsonlPath'),
  writeJsonlPath: (tab, jsonlPath) => writeField(tab, 'jsonlPath', jsonlPath),
  readSummary: (tab) => readField(tab, 'summary'),
  writeSummary: (tab, summary) => writeField(tab, 'summary', summary),

  parsePaneTitle,
  sessionIdFromJsonlPath,
  readRuntimeSnapshot: readCodexRuntimeSnapshot,
  readSessionHistoryStats: readCodexSessionHistoryStats,
  preflight: codexAgentPreflight,
  writeWorkspacePrompt: writeCodexPromptFile,
};
