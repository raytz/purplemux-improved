import { beforeEach, describe, expect, it } from 'vitest';
import { verifyTokenValue } from '@/lib/cli-token';

beforeEach(() => {
  const state = globalThis as unknown as { __ptCliToken?: string };
  state.__ptCliToken = 'a'.repeat(64);
});

describe('CLI token verification', () => {
  it('compares encoded byte lengths before timing-safe comparison', () => {
    expect(() => verifyTokenValue(`${'a'.repeat(63)}é`)).not.toThrow();
    expect(verifyTokenValue(`${'a'.repeat(63)}é`)).toBe(false);
    expect(verifyTokenValue('a'.repeat(64))).toBe(true);
  });
});
