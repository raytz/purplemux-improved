import type { NextApiRequest, NextApiResponse } from 'next';
import { describe, expect, it, vi } from 'vitest';
import handler from '@/pages/api/timeline/entries';
import { readEntriesBefore } from '@/lib/session-parser';

vi.mock('@/lib/session-parser', () => ({ readEntriesBefore: vi.fn() }));
vi.mock('@/lib/path-validation', () => ({ isAllowedJsonlPath: () => true, isCodexJsonlPath: () => false }));

describe('timeline entries JSON errors', () => {
  it.each([
    ['ENOENT', 404, 'transcript-not-found'],
    ['EACCES', 403, 'transcript-access-denied'],
    ['EIO', 500, 'transcript-read-failed'],
  ])('maps %s to a stable error response', async (code, status, error) => {
    vi.mocked(readEntriesBefore).mockRejectedValueOnce(Object.assign(new Error(), { code }));
    const res = { status: vi.fn().mockReturnThis(), json: vi.fn() };
    const req: Partial<NextApiRequest> = { method: 'GET', query: { jsonlPath: '/subagents/agent-review.jsonl', beforeByte: '128' } };
    await handler(req as NextApiRequest, res as unknown as NextApiResponse);
    expect(res.status).toHaveBeenCalledWith(status);
    expect(res.json).toHaveBeenCalledWith({ error });
  });
});
