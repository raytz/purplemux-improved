import { spawn } from 'node:child_process';
import { StringDecoder } from 'node:string_decoder';

const MAX_DIFF_CHARACTERS = 60_000;
const MAX_STDERR_BYTES = 64 * 1024;

export const readGitDiffEvidence = (cwd: string, base: string, tree: string): Promise<{ diff: string; truncated: boolean }> =>
  new Promise((resolve, reject) => {
    const child = spawn('git', ['-C', cwd, 'diff', '--no-ext-diff', '--no-textconv', '--no-color', '--unified=3', base, tree, '--'], {
      timeout: 15_000,
      env: { ...process.env, GIT_INDEX_FILE: undefined, GIT_TERMINAL_PROMPT: '0', GIT_OPTIONAL_LOCKS: '0', GIT_EDITOR: 'true' },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    const decoder = new StringDecoder('utf8');
    const parts: string[] = [];
    const errors: Buffer[] = [];
    let characters = 0;
    let errorBytes = 0;
    let truncated = false;

    const collect = (text: string) => {
      const remaining = MAX_DIFF_CHARACTERS - characters;
      if (text.length > remaining) truncated = true;
      if (remaining > 0) {
        const part = truncated ? text.slice(0, remaining).replace(/[\uD800-\uDBFF]$/, '') : text;
        parts.push(part);
        characters += part.length;
      }
    };

    child.stdout.on('data', (chunk: Buffer) => {
      if (!truncated) collect(decoder.write(chunk));
    });
    child.stderr.on('data', (chunk: Buffer) => {
      const remaining = MAX_STDERR_BYTES - errorBytes;
      if (remaining <= 0) return;
      const part = chunk.subarray(0, remaining);
      errors.push(part);
      errorBytes += part.length;
    });
    child.on('error', reject);
    child.on('close', (code, signal) => {
      if (code !== 0) {
        const detail = Buffer.concat(errors).toString('utf8').trim();
        reject(new Error(`git diff failed (${signal ?? code})${detail ? `: ${detail}` : ''}`));
        return;
      }
      if (!truncated) collect(decoder.end());
      resolve({ diff: parts.join(''), truncated });
    });
  });
