// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';
import ToolsRequiredPage from '@/pages/tools-required';

const router = vi.hoisted(() => ({ query: {} as { from?: string | string[] } }));
vi.mock('next/router', () => ({ useRouter: () => router }));
vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }));
vi.mock('@/components/layout/app-logo', () => ({ default: () => null }));
vi.mock('@/components/features/login/codex-install-guide-dialog', () => ({ default: () => null }));

afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

it.each([
  ['/file-preview?file=%2Fuploads%2Fmy%20file.png', '/file-preview?file=%2Fuploads%2Fmy%20file.png'],
  ['/my files?tab=one two#part one', '/my%20files?tab=one%20two#part%20one'],
  ['//evil.com', '/'], ['https://evil.com', '/'], ['/\\evil.com', '/'], ['/\nevil.com', '/'],
  [['/first', '/second'], '/'],
] as const)('returns from tools-required after successful preflight for %j', async (from, expected) => {
  vi.stubEnv('NEXT_PUBLIC_BASE_PATH', '/purplemux');
  const location = new URL('http://localhost/purplemux/tools-required');
  if (typeof from === 'string') {
    location.search = `?from=${encodeURIComponent(from)}`;
    router.query = { from: location.searchParams.get('from')! };
  } else {
    router.query = { from: [...from] };
  }
  const target = { set href(value: string) { location.href = new URL(value, location).href; } };
  vi.stubGlobal('window', Object.create(window, { location: { value: target } }));
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({
    tmux: { installed: true, compatible: true }, git: { installed: true }, codex: { installed: false },
  })));
  const root = createRoot(document.createElement('div'));
  try {
    await act(async () => root.render(createElement(ToolsRequiredPage)));
    expect(location.href).toBe(`http://localhost/purplemux${expected}`);
  } finally {
    await act(async () => root.unmount());
  }
});
