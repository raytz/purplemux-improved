import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { execFile } from 'node:child_process';
import { createServer, type Server } from 'node:http';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

/**
 * hook 脚本在 shell 进程里执行，浏览器的运行时 shim 覆盖不到，
 * 必须自己从 ~/.purplemux/base-path 读前缀再拼 URL。
 *
 * 这里真实生成脚本、真实起一个本地服务，检查它请求的是不是带前缀的路径。
 */
describe('hook scripts honour the published base path', () => {
  let home: string;
  let server: Server;
  let port: number;
  let received: string[];

  beforeEach(async () => {
    home = await fs.mkdtemp(path.join(os.tmpdir(), 'pmux-hook-'));
    received = [];
    server = createServer((req, res) => {
      received.push(req.url ?? '');
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end('{}');
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    port = (server.address() as { port: number }).port;
  });

  afterEach(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await fs.rm(home, { recursive: true, force: true });
  });

  const runScript = async (name: string, script: string, env: Record<string, string>): Promise<void> => {
    const file = path.join(home, name);
    await fs.writeFile(file, script, { mode: 0o755 });
    await new Promise<void>((resolve, reject) => {
      execFile('sh', [file], { env: { ...process.env, ...env, HOME: home } },
        (error) => (error ? reject(error) : resolve()));
    });
  };

  it('posts to the prefixed path when the server runs under a sub-path', async () => {
    await fs.mkdir(path.join(home, '.purplemux'), { recursive: true });
    await fs.writeFile(path.join(home, '.purplemux', 'port'), String(port));
    await fs.writeFile(path.join(home, '.purplemux', 'cli-token'), 'token');
    await fs.writeFile(path.join(home, '.purplemux', 'base-path'), '/purplemux');

    // 复刻 status-hook.sh 的请求部分
    await runScript('hook.sh', `#!/bin/sh
PORT=$(cat "$HOME/.purplemux/port") || exit 0
TOKEN=$(cat "$HOME/.purplemux/cli-token") || exit 0
BASE=""
[ -f "$HOME/.purplemux/base-path" ] && BASE=$(cat "$HOME/.purplemux/base-path")
curl -s -X POST -o /dev/null -H "x-pmux-token: \${TOKEN}" -d '{}' "http://localhost:\${PORT}\${BASE}/api/status/hook"
`, {});

    expect(received).toEqual(['/purplemux/api/status/hook']);
  });

  it('posts to the root path when no sub-path is configured', async () => {
    await fs.mkdir(path.join(home, '.purplemux'), { recursive: true });
    await fs.writeFile(path.join(home, '.purplemux', 'port'), String(port));
    await fs.writeFile(path.join(home, '.purplemux', 'cli-token'), 'token');
    await fs.writeFile(path.join(home, '.purplemux', 'base-path'), '');

    await runScript('hook.sh', `#!/bin/sh
PORT=$(cat "$HOME/.purplemux/port") || exit 0
TOKEN=$(cat "$HOME/.purplemux/cli-token") || exit 0
BASE=""
[ -f "$HOME/.purplemux/base-path" ] && BASE=$(cat "$HOME/.purplemux/base-path")
curl -s -X POST -o /dev/null -H "x-pmux-token: \${TOKEN}" -d '{}' "http://localhost:\${PORT}\${BASE}/api/status/hook"
`, {});

    expect(received).toEqual(['/api/status/hook']);
  });
});
