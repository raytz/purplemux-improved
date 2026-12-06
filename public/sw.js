try {
  // 用相对路径：service worker 注册在 /<basePath>/sw.js 时，
  // 根绝对路径 '/notification-history.js' 在子路径部署下会 404。
  importScripts('notification-history.js');
} catch (error) {
  console.warn('Notification history unavailable', error);
}

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => {
  e.waitUntil(self.clients.claim());
});

// 子路径部署时资源要带 basePath 前缀。用注册作用域做相对拼接。
// 真实浏览器里 scope 是绝对地址（https://host/purplemux/），剥掉 scheme+host
// 后根部署得到 '/'，结果仍是原来的 '/xxx.png'、'/'；子路径下带前缀。
// 这里不用 new URL：service worker 沙箱里 URL 是宿主全局，
// 在只注入了 Response 的 vm 沙箱（见 notification-worker 测试）里并不存在。
const scopePath = (relativePath) => {
  const scope = (self.registration && self.registration.scope) || '/';
  const pathOnly = scope.replace(/[?#].*$/, '');
  const origin = pathOnly.match(/^[a-z][a-z0-9+.-]*:\/\/[^/]+/i);
  let base = origin ? pathOnly.slice(origin[0].length) : pathOnly;
  if (!base.startsWith('/')) base = `/${base}`;
  if (!base.endsWith('/')) base = `${base}/`;
  return `${base}${relativePath}`;
};

self.addEventListener('push', (event) => {
  const data = event.data?.json() ?? {};
  const title = data.title || 'Task Complete';
  const options = {
    body: data.body || '',
    icon: scopePath('android-chrome-192x192.png'),
    badge: scopePath('favicon-32x32.png'),
    tag: data.claudeSessionId ? `session:${data.providerId || 'claude'}:${data.claudeSessionId}` : undefined,
    renotify: !!data.claudeSessionId,
    data: {
      tabId: data.tabId,
      workspaceId: data.workspaceId,
      providerId: data.providerId || 'claude',
      claudeSessionId: data.claudeSessionId || null,
      workspaceName: data.workspaceName || '',
      workspaceDir: data.workspaceDir || null,
    },
  };

  event.waitUntil(self.registration.showNotification(title, options).then(async () => {
    if (!data.workspaceId || !data.tabId) return;
    await self.notificationHistory?.save({
      ...options.data, agentSessionId: options.data.claudeSessionId, title, body: options.body,
      id: data.notificationId || crypto.randomUUID(), sentAt: Date.now(),
    }).catch(() => {});
  }));
});

self.addEventListener('message', (event) => {
  if (event.data?.type === 'clear-notifications') {
    event.waitUntil(
      self.registration.getNotifications().then((notifications) => {
        notifications.forEach((n) => n.close());
      })
    );
  }
});

const PUSH_NAV_CACHE = 'push-nav';
const PUSH_NAV_KEY = '/_push-pending';

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const { tabId, workspaceId, providerId, claudeSessionId, workspaceName, workspaceDir } = event.notification.data || {};
  const navData = { tabId, workspaceId, providerId, claudeSessionId, workspaceName, workspaceDir };

  event.waitUntil(
    caches.open(PUSH_NAV_CACHE).then((cache) =>
      cache.put(PUSH_NAV_KEY, new Response(JSON.stringify(navData)))
    ).then(() =>
      self.clients.matchAll({ type: 'window', includeUncontrolled: true })
    ).then((windowClients) => {
      for (const client of windowClients) {
        if (client.url.includes(self.location.origin)) {
          client.postMessage({ type: 'notification-click', ...navData });
          return client.focus();
        }
      }
      return self.clients.openWindow(scopePath(''));
    })
  );
});
