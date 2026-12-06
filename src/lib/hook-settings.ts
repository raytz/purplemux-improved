import fs from 'fs/promises';
import path from 'path';
import os from 'os';
import { createLogger } from '@/lib/logger';
import { STATUSLINE_SCRIPT_PATH, STATUSLINE_SCRIPT_CONTENT } from '@/lib/statusline-script';
import { CLAUDE_LAUNCHER_FILENAME, CLAUDE_LAUNCHER_SCRIPT } from '@/lib/providers/claude/launcher';
import { getBasePath } from '@/lib/base-path';

const log = createLogger('hooks');
const codexLog = createLogger('codex-hook');

const BASE_DIR = path.join(os.homedir(), '.purplemux');
const HOOKS_FILE = path.join(BASE_DIR, 'hooks.json');
const PORT_FILE = path.join(BASE_DIR, 'port');
const BASE_PATH_FILE = path.join(BASE_DIR, 'base-path');
const HOOK_SCRIPT = path.join(BASE_DIR, 'status-hook.sh');
const QUESTION_SCRIPT = path.join(BASE_DIR, 'question-hook.sh');
const CODEX_HOOK_SCRIPT = path.join(BASE_DIR, 'codex-hook.sh');

export const HOOK_SETTINGS_PATH = HOOKS_FILE;
export const CODEX_HOOK_SCRIPT_PATH = CODEX_HOOK_SCRIPT;

export const HOOK_SCRIPT_CONTENT = `#!/bin/sh
EVENT="\${1:-poll}"
PORT_FILE="$HOME/.purplemux/port"
TOKEN_FILE="$HOME/.purplemux/cli-token"
BASE_PATH_FILE="$HOME/.purplemux/base-path"
[ -f "$PORT_FILE" ] || exit 0
[ -f "$TOKEN_FILE" ] || exit 0
PORT=$(cat "$PORT_FILE")
TOKEN=$(cat "$TOKEN_FILE")
# 子路径部署时接口路径要带前缀（服务端启动时写入本文件）
BASE=""
[ -f "$BASE_PATH_FILE" ] && BASE=$(cat "$BASE_PATH_FILE")
SESSION=$(tmux display-message -p '#{session_name}' 2>/dev/null) || SESSION=""

NOTIFICATION_TYPE=""
if [ "$EVENT" = "notification" ]; then
  NOTIFICATION_TYPE=$(sed -n 's/.*"notification_type"[[:space:]]*:[[:space:]]*"\\([^"]*\\)".*/\\1/p')
fi

PAYLOAD="{\\"event\\":\\"\${EVENT}\\",\\"session\\":\\"\${SESSION}\\""
if [ -n "$NOTIFICATION_TYPE" ]; then
  PAYLOAD="\${PAYLOAD},\\"notificationType\\":\\"\${NOTIFICATION_TYPE}\\""
fi
PAYLOAD="\${PAYLOAD}}"

curl -s -X POST -o /dev/null -H 'Content-Type: application/json' -H "x-pmux-token: \${TOKEN}" -d "$PAYLOAD" "http://localhost:\${PORT}\${BASE}/api/status/hook" 2>/dev/null
exit 0
`;

const CODEX_HOOK_SCRIPT_CONTENT = `#!/usr/bin/env bash
set -u
PORT_FILE="$HOME/.purplemux/port"
TOKEN_FILE="$HOME/.purplemux/cli-token"
BASE_PATH_FILE="$HOME/.purplemux/base-path"
[ -f "$PORT_FILE" ] || exit 0
[ -f "$TOKEN_FILE" ] || exit 0
PORT=$(cat "$PORT_FILE")
TOKEN=$(cat "$TOKEN_FILE")
# 子路径部署时接口路径要带前缀（服务端启动时写入本文件）
BASE=""
[ -f "$BASE_PATH_FILE" ] && BASE=$(cat "$BASE_PATH_FILE")
SESSION=$(tmux display-message -p -t "\${TMUX_PANE:?}" '#{session_name}' 2>/dev/null) || exit 0

curl -sS -X POST -o /dev/null \\
  -H "x-pmux-token: \${TOKEN}" \\
  -H "Content-Type: application/json" \\
  --data-binary @- \\
  "http://localhost:\${PORT}\${BASE}/api/status/hook?provider=codex&tmuxSession=\${SESSION}" 2>/dev/null || true
exit 0
`;

const QUESTION_SCRIPT_CONTENT = `#!/bin/sh
PORT=$(cat "$HOME/.purplemux/port") || exit 0
TOKEN=$(cat "$HOME/.purplemux/cli-token") || exit 0
# 子路径部署时接口路径要带前缀（服务端启动时写入本文件）
BASE=""
[ -f "$HOME/.purplemux/base-path" ] && BASE=$(cat "$HOME/.purplemux/base-path")
SESSION=$(tmux display-message -p -t "\${TMUX_PANE:?}" '#{session_name}') || exit 0
exec curl --silent --fail --max-time 1800 -H "x-pmux-token: $TOKEN" -H "x-pmux-session: $SESSION" \\
  -H 'Content-Type: application/json' --data-binary @- "http://127.0.0.1:$PORT$BASE/api/claude/question?hook=1"
`;

const hookEntry = (event: string, timeout = 3) => [
  {
    matcher: '',
    hooks: [
      {
        type: 'command',
        command: `sh "${HOOK_SCRIPT}" ${event}`,
        timeout,
      },
    ],
  },
];

const buildHookSettings = () => ({
  hooks: {
    PermissionRequest: [{ matcher: 'AskUserQuestion', hooks: [
      { type: 'command', command: `sh "${QUESTION_SCRIPT}"`, timeout: 1805 },
    ] }],
    SessionStart: hookEntry('session-start'),
    UserPromptSubmit: hookEntry('prompt-submit'),
    Notification: hookEntry('notification'),
    Stop: hookEntry('stop'),
    StopFailure: hookEntry('stop'),
    PreCompact: hookEntry('pre-compact'),
    PostCompact: hookEntry('post-compact'),
  },
  statusLine: {
    type: 'command' as const,
    command: `sh "${STATUSLINE_SCRIPT_PATH}"`,
  },
});

const writeManagedScript = async (target: string, body: string, mode: number): Promise<void> => {
  try {
    const existing = await fs.readFile(target, 'utf-8');
    if (existing !== body) {
      await fs.writeFile(target, body, { mode });
    }
  } catch {
    await fs.writeFile(target, body, { mode });
  }
};

export interface IEnsureHookSettingsResult {
  codexHookInstallFailed: boolean;
}

export const ensureHookSettings = async (port: number): Promise<IEnsureHookSettingsResult> => {
  await fs.mkdir(BASE_DIR, { recursive: true });
  await writeManagedScript(path.join(BASE_DIR, CLAUDE_LAUNCHER_FILENAME), CLAUDE_LAUNCHER_SCRIPT, 0o600);

  await fs.writeFile(PORT_FILE, String(port), { mode: 0o600 });
  // 发布运行期 basePath：pmuxi CLI 与其它本地工具据此拼接子路径前缀。
  await fs.writeFile(BASE_PATH_FILE, getBasePath(), { mode: 0o600 });

  await writeManagedScript(HOOK_SCRIPT, HOOK_SCRIPT_CONTENT, 0o755);
  await writeManagedScript(QUESTION_SCRIPT, QUESTION_SCRIPT_CONTENT, 0o700);
  await writeManagedScript(STATUSLINE_SCRIPT_PATH, STATUSLINE_SCRIPT_CONTENT, 0o755);

  let codexHookInstallFailed = false;
  try {
    await writeManagedScript(CODEX_HOOK_SCRIPT, CODEX_HOOK_SCRIPT_CONTENT, 0o700);
  } catch (err) {
    codexHookInstallFailed = true;
    codexLog.error({ err }, 'codex-hook script write failed');
  }

  const settings = buildHookSettings();
  const content = JSON.stringify(settings, null, 2) + '\n';

  try {
    const existing = await fs.readFile(HOOKS_FILE, 'utf-8');
    if (existing === content) return { codexHookInstallFailed };
  } catch {
    // file doesn't exist yet
  }

  await fs.writeFile(HOOKS_FILE, content, { mode: 0o600 });
  log.debug(`${HOOKS_FILE} created`);
  return { codexHookInstallFailed };
};

export const removePortFile = async (): Promise<void> => {
  try {
    await fs.unlink(PORT_FILE);
  } catch {
    // already removed
  }
  try {
    await fs.unlink(BASE_PATH_FILE);
  } catch {
    // already removed
  }
};
