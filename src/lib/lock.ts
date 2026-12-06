import fs from 'fs';
import fsp from 'fs/promises';
import path from 'path';
import os from 'os';
import http from 'http';
import { createLogger } from '@/lib/logger';
import { getBasePath } from '@/lib/base-path';

const log = createLogger('lock');

const BASE_DIR = path.join(os.homedir(), '.purplemux');
const LOCK_FILE = path.join(BASE_DIR, 'pmux.lock');
const BASE_PATH_FILE = path.join(BASE_DIR, 'base-path');

interface ILockData {
  pid: number;
  port: number;
  startedAt: number;
}

const readLockData = async (): Promise<ILockData | null> => {
  try {
    const raw = await fsp.readFile(LOCK_FILE, 'utf-8');
    return JSON.parse(raw) as ILockData;
  } catch {
    return null;
  }
};

const writeLockData = async (data: ILockData): Promise<void> => {
  const content = JSON.stringify(data, null, 2) + '\n';
  const fd = await fsp.open(LOCK_FILE, 'wx', 0o600);
  try {
    await fd.writeFile(content);
  } finally {
    await fd.close();
  }
};

const isPidAlive = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

/**
 * 候选的健康检查路径。
 *
 * 已有实例可能跑在另一个 basePath 下（例如升级把 /foo 换成了 /purplemux，
 * 或反过来）。此时本进程的 basePath 与运行实例的前缀不一致，
 * 只探测「无前缀 + 本进程前缀」两个候选都会 404，
 * 会被误判为「不是 purplemux」而错误抢占正在使用的锁。
 *
 * 因此还要把服务端发布在 base-path 文件里的运行期前缀纳入候选，
 * 那个文件此刻仍保存着运行实例的前缀。
 */
const healthPaths = (): string[] => {
  const prefixes = ['', getBasePath()];
  try {
    const persisted = fs.readFileSync(BASE_PATH_FILE, 'utf-8').trim();
    if (persisted) {
      const normalized = persisted.startsWith('/') ? persisted.replace(/\/+$/, '') : `/${persisted.replace(/\/+$/, '')}`;
      prefixes.push(normalized);
    }
  } catch {
    // 文件不存在：没有额外候选
  }
  return [...new Set(prefixes.map((prefix) => `${prefix}/api/health`))];
};

const checkHealth = (port: number): Promise<boolean> =>
  new Promise((resolve) => {
    const paths = healthPaths();
    let settled = false;
    // 同一个请求可能先后触发 'timeout' 与 'error'（timeout 里 destroy 后），
    // 若不设标志，回退链会被推进两次而跳过中间候选。
    const settle = (healthy: boolean) => {
      if (settled) return;
      settled = true;
      resolve(healthy);
    };
    const tryPath = (index: number) => {
      if (settled) return;
      if (index >= paths.length) {
        settle(false);
        return;
      }
      // 每个请求单独记录是否已推进回退链：timeout 里 destroy 后还会触发 'error'，
      // settled 只防重复 resolve，无法阻止回退链被推进两次。
      let advanced = false;
      const advance = () => {
        if (advanced || settled) return;
        advanced = true;
        tryPath(index + 1);
      };
      const req = http.get(`http://127.0.0.1:${port}${paths[index]}`, { timeout: 2000 }, (res) => {
        let body = '';
        res.on('data', (chunk: Buffer) => {
          body += chunk;
        });
        res.on('end', () => {
          try {
            if (JSON.parse(body).app === 'purplemux') {
              settle(true);
              return;
            }
          } catch {
            // 不是 JSON：继续尝试下一个候选
          }
          advance();
        });
      });
      req.on('error', advance);
      req.on('timeout', () => {
        advance();
        req.destroy();
      });
    };
    tryPath(0);
  });

const removeStaleLock = async (): Promise<void> => {
  try {
    await fsp.unlink(LOCK_FILE);
  } catch {
    // already removed
  }
};

export const acquireLock = async (port: number): Promise<void> => {
  await fsp.mkdir(BASE_DIR, { recursive: true });

  const data: ILockData = { pid: process.pid, port, startedAt: Date.now() };

  try {
    await writeLockData(data);
    log.debug(`Lock acquired (pid=${process.pid})`);
    return;
  } catch (err: unknown) {
    const code = (err as NodeJS.ErrnoException).code;

    if (code === 'EACCES') {
      console.error(`\x1b[31mCannot acquire lock: ${LOCK_FILE} has wrong permissions.\x1b[0m`);
      console.error('If you previously ran purplemux with sudo, remove the lock file manually:');
      console.error(`  sudo rm ${LOCK_FILE}`);
      process.exit(1);
    }

    if (code !== 'EEXIST') throw err;
  }

  const existing = await readLockData();

  if (!existing) {
    await removeStaleLock();
    await writeLockData(data);
    log.debug(`Lock acquired after removing empty lock (pid=${process.pid})`);
    return;
  }

  if (existing.pid === process.pid) {
    log.debug('Lock already held by this process');
    return;
  }

  if (!isPidAlive(existing.pid)) {
    log.warn(`Stale lock found (pid=${existing.pid} is dead), reclaiming`);
    await removeStaleLock();
    await writeLockData(data);
    log.debug(`Lock acquired (pid=${process.pid})`);
    return;
  }

  const healthy = await checkHealth(existing.port);
  if (healthy) {
    console.error(`\x1b[31mpurplemux is already running (pid=${existing.pid}, port=${existing.port})\x1b[0m`);
    process.exit(1);
  }

  log.warn(`PID ${existing.pid} is alive but not purplemux, reclaiming lock`);
  await removeStaleLock();
  await writeLockData(data);
  log.debug(`Lock acquired (pid=${process.pid})`);
};

export const releaseLock = (): void => {
  try {
    const raw = fs.readFileSync(LOCK_FILE, 'utf-8');
    const data = JSON.parse(raw) as ILockData;
    if (data.pid === process.pid) {
      fs.unlinkSync(LOCK_FILE);
    }
  } catch {
    // already removed or unreadable
  }
};

export const registerLockCleanup = (): void => {
  process.on('exit', releaseLock);
};
