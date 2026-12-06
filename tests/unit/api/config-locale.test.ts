import type { NextApiRequest, NextApiResponse } from 'next';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ updateConfig: vi.fn() }));

vi.mock('@/lib/config-store', () => ({ updateConfig: mocks.updateConfig }));

import handler from '@/pages/api/config/locale';

const run = async (method: string, body?: unknown) => {
  const headers: Record<string, string> = {};
  const result = { statusCode: 0, body: undefined as unknown };
  const res = {
    setHeader: (key: string, value: string) => { headers[key] = value; },
    status(code: number) { result.statusCode = code; return this; },
    json(data: unknown) { result.body = data; return this; },
  } as unknown as NextApiResponse;

  await handler({ method, body } as NextApiRequest, res);
  return { ...result, headers };
};

beforeEach(() => {
  vi.clearAllMocks();
  mocks.updateConfig.mockResolvedValue({ locale: 'ja' });
});

describe('local locale endpoint', () => {
  it('stores a supported locale in the hosting instance', async () => {
    const response = await run('PATCH', { locale: 'ja' });

    expect(response.statusCode).toBe(200);
    expect(response.body).toEqual({ ok: true, locale: 'ja' });
    expect(mocks.updateConfig).toHaveBeenCalledWith({ locale: 'ja' });
    expect(response.headers['Cache-Control']).toBe('no-store');
  });

  it('rejects unsupported locales', async () => {
    const response = await run('PATCH', { locale: 'xx' });

    expect(response.statusCode).toBe(400);
    expect(mocks.updateConfig).not.toHaveBeenCalled();
  });

  it('rejects other methods', async () => {
    const response = await run('GET');

    expect(response.statusCode).toBe(405);
    expect(response.headers.Allow).toBe('PATCH');
  });
});
