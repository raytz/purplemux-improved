import path from 'path';
import os from 'os';

const BASE_DIR = path.join(os.homedir(), '.purplemux');
export const STATUSLINE_SCRIPT_PATH = path.join(BASE_DIR, 'statusline.sh');
export const RATE_LIMITS_FILE = path.join(BASE_DIR, 'rate-limits.json');

export const STATUSLINE_SCRIPT_CONTENT = `#!/bin/sh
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
curl -sf --max-time 2 -X POST \\
  -H 'Content-Type: application/json' \\
  -H "x-pmux-token: \${TOKEN}" \\
  --data-binary @- \\
  "http://localhost:\${PORT}\${BASE}/api/status/statusline" 2>/dev/null || exit 0
`;
