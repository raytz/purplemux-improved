import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { expect, it, vi } from 'vitest';

it('delivers and opens a push even when the history script fails to load', async () => {
  const handlers = new Map();
  const openWindow = vi.fn();
  const showNotification = vi.fn().mockResolvedValue(undefined);
  runInNewContext(readFileSync('public/sw.js', 'utf8'), {
    importScripts: () => { throw new Error('script unavailable'); },
    console: { warn: vi.fn() }, Response,
    caches: { open: async () => ({ put: vi.fn() }) },
    self: {
      addEventListener: handlers.set.bind(handlers),
      registration: { showNotification }, clients: { matchAll: async () => [], openWindow },
    },
  });
  expect(handlers.has('install')).toBe(true);
  const waitUntil = vi.fn();
  const data = { tabId: 'tab', workspaceId: 'ws', notificationId: 'id' };
  handlers.get('push')({ data: { json: () => data }, waitUntil });
  await waitUntil.mock.calls[0][0];
  expect(showNotification).toHaveBeenCalledOnce();
  handlers.get('notificationclick')({ notification: { close: vi.fn(), data }, waitUntil });
  await waitUntil.mock.calls[1][0];
  expect(openWindow).toHaveBeenCalledWith('/');
});

it('resolves notification icons and the fallback window against the registration scope', async () => {
  const handlers = new Map();
  const openWindow = vi.fn();
  const showNotification = vi.fn().mockResolvedValue(undefined);
  runInNewContext(readFileSync('public/sw.js', 'utf8'), {
    importScripts: () => { throw new Error('script unavailable'); },
    console: { warn: vi.fn() }, Response,
    caches: { open: async () => ({ put: vi.fn() }) },
    self: {
      addEventListener: handlers.set.bind(handlers),
      registration: { showNotification, scope: 'https://app.example.com/purplemux/' },
      clients: { matchAll: async () => [], openWindow },
    },
  });
  const waitUntil = vi.fn();
  const data = { tabId: 'tab', workspaceId: 'ws', notificationId: 'id' };
  handlers.get('push')({ data: { json: () => data }, waitUntil });
  await waitUntil.mock.calls[0][0];
  expect(showNotification).toHaveBeenCalledWith(
    'Task Complete',
    expect.objectContaining({
      icon: '/purplemux/android-chrome-192x192.png',
      badge: '/purplemux/favicon-32x32.png',
    }),
  );
  handlers.get('notificationclick')({ notification: { close: vi.fn(), data }, waitUntil });
  await waitUntil.mock.calls[1][0];
  expect(openWindow).toHaveBeenCalledWith('/purplemux/');
});

it('ignores a query string on the registration scope', async () => {
  const handlers = new Map();
  const openWindow = vi.fn();
  const showNotification = vi.fn().mockResolvedValue(undefined);
  runInNewContext(readFileSync('public/sw.js', 'utf8'), {
    importScripts: () => { throw new Error('script unavailable'); },
    console: { warn: vi.fn() }, Response,
    caches: { open: async () => ({ put: vi.fn() }) },
    self: {
      addEventListener: handlers.set.bind(handlers),
      registration: { showNotification, scope: 'https://app.example.com/purplemux/?v=2' },
      clients: { matchAll: async () => [], openWindow },
    },
  });
  const waitUntil = vi.fn();
  const data = { tabId: 'tab', workspaceId: 'ws', notificationId: 'id' };
  handlers.get('push')({ data: { json: () => data }, waitUntil });
  await waitUntil.mock.calls[0][0];
  expect(showNotification).toHaveBeenCalledWith(
    'Task Complete',
    expect.objectContaining({ icon: '/purplemux/android-chrome-192x192.png' }),
  );
  handlers.get('notificationclick')({ notification: { close: vi.fn(), data }, waitUntil });
  await waitUntil.mock.calls[1][0];
  expect(openWindow).toHaveBeenCalledWith('/purplemux/');
});

it('keeps root deployment paths unchanged when the scope is absolute', async () => {
  const handlers = new Map();
  const openWindow = vi.fn();
  const showNotification = vi.fn().mockResolvedValue(undefined);
  runInNewContext(readFileSync('public/sw.js', 'utf8'), {
    importScripts: () => { throw new Error('script unavailable'); },
    console: { warn: vi.fn() }, Response,
    caches: { open: async () => ({ put: vi.fn() }) },
    self: {
      addEventListener: handlers.set.bind(handlers),
      registration: { showNotification, scope: 'https://app.example.com/' },
      clients: { matchAll: async () => [], openWindow },
    },
  });
  const waitUntil = vi.fn();
  const data = { tabId: 'tab', workspaceId: 'ws', notificationId: 'id' };
  handlers.get('push')({ data: { json: () => data }, waitUntil });
  await waitUntil.mock.calls[0][0];
  expect(showNotification).toHaveBeenCalledWith(
    'Task Complete',
    expect.objectContaining({
      icon: '/android-chrome-192x192.png',
      badge: '/favicon-32x32.png',
    }),
  );
  handlers.get('notificationclick')({ notification: { close: vi.fn(), data }, waitUntil });
  await waitUntil.mock.calls[1][0];
  expect(openWindow).toHaveBeenCalledWith('/');
});
