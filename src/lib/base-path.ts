/**
 * 子路径部署支持：应用里写死的根绝对路径（fetch('/api/...')、
 * window.location.href='/login'、new WebSocket('.../api/...') 等）需要统一加前缀；
 * basePath 本身只影响 Next 自己的链接与静态资源。
 *
 * 前缀的来源分两侧，两者必须一致：
 *   - Next 构建出的客户端 / 服务端 bundle：process.env.NEXT_PUBLIC_BASE_PATH
 *     被构建期内联成字面量（next.config.ts 的 env 配置）。
 *   - 独立 tsup 打包的自定义服务端：Next 的内联不生效，只能读运行期的
 *     process.env.NEXT_PUBLIC_BASE_PATH —— 由 server.ts 从「实际运行的构建产物」
 *     写入，保证自定义服务端与 Next 侧使用同一个前缀。
 */
const normalize = (value: string): string => {
  const trimmed = value.trim();
  if (!trimmed || trimmed === '/') return '';
  const withSlash = trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
  return withSlash.replace(/\/+$/, '');
};

/** 当前部署使用的 basePath；未配置子路径时为空字符串（部署在域名根路径）。 */
export const getBasePath = (): string => normalize(process.env.NEXT_PUBLIC_BASE_PATH ?? '');

export const isSafeInternalPath = (value: unknown): value is string =>
  typeof value === 'string' && /^\/(?!\/)/.test(value) && !/[\x00-\x1f\x7f\\]/.test(value);

/**
 * 给应用内部路径加 basePath 前缀。
 *
 * 入参必须是未加前缀的站内绝对路径。不能根据 startsWith 推断「已带前缀」：
 * basePath 可能与应用顶级路由同名（如 `/api`），
 * 那样会把 `/api/health` 误判成已加前缀而漏加。
 * 来源不可控、可能已带前缀的值用 withBaseOnce。
 */
export const withBase = (path: string): string => {
  const base = getBasePath();
  if (!base) return path;
  // 只处理站点根相对路径。相对路径（'api/x'）、协议相对地址（'//host/x'）
  // 与绝对地址（'https://host/x'）都不是应用内部路径，不能加前缀。
  if (!path.startsWith('/') || path.startsWith('//')) return path;
  return `${base}${path}`;
};

/**
 * 给外部传入、可能已带前缀的站内路径加前缀，已带前缀时原样返回。
 * 仅用于 returnTo 这类来源不可控的值；内部字面量路径用 withBase。
 */
export const withBaseOnce = (path: string): string => {
  const base = getBasePath();
  if (!base) return path;
  if (!path.startsWith('/') || path.startsWith('//')) return path;
  if (path === base || path.startsWith(`${base}/`)) return path;
  return `${base}${path}`;
};

/** 去掉 basePath 前缀，得到应用内部使用的路径（没有前缀时原样返回）。 */
export const withoutBase = (path: string): string => {
  const base = getBasePath();
  if (!base) return path;
  // 请求里的 pathname 可能是 percent-encoded 形态，而 basePath 是原始形态。
  const candidates = base === encodeURI(base) ? [base] : [base, encodeURI(base)];
  for (const candidate of candidates) {
    if (path === candidate) return '/';
    if (path.startsWith(`${candidate}/`)) return path.slice(candidate.length) || '/';
  }
  return path;
};

/**
 * 给同源地址加前缀；跨域地址原样返回。
 * 运行时 shim 会拦截页面上的所有 fetch/WebSocket/EventSource，
 * 跨域请求的 pathname 不能被改写，否则会请求到不存在的地址。
 */
const httpOrigin = (origin: string): string =>
  origin.replace(/^ws(s)?:\/\//i, (_match, secure: string | undefined) =>
    (secure ? 'https://' : 'http://'));

const withBaseSameOrigin = (url: URL, origin: string): URL => {
  // WebSocket 的 origin 协议是 ws:/wss:，与页面的 http:/https: 不同，
  // 直接比较会把同源的 ws:// 请求误判成跨域，导致漏加前缀。
  if (httpOrigin(url.origin) !== httpOrigin(origin)) return url;
  // 这里用幂等版本：Next 的 route-loader 会用 fetch 加载已经带前缀的
  // `/<basePath>/_next/static/...css`，再补一次会 404。
  const patched = withBaseOnce(url.pathname);
  if (patched === url.pathname) return url;
  url.pathname = patched;
  return url;
};

/** 解析出要请求的地址；同源地址加前缀，跨域或无法解析时原样返回。 */
const resolveTarget = (url: string | URL): string => {
  try {
    const u = new URL(String(url), window.location.href);
    return withBaseSameOrigin(u, window.location.origin).href;
  } catch {
    return String(url);
  }
};

/** WebSocket 只接受 ws:/wss:，相对地址按页面地址解析后要换成对应协议。 */
const resolveWebSocketTarget = (url: string | URL): string =>
  resolveTarget(url).replace(/^http:/i, 'ws:').replace(/^https:/i, 'wss:');

/** 在浏览器端安装 fetch / WebSocket / EventSource 的前缀 shim（只做一次）。 */
export const installBasePathShim = (): void => {
  const base = getBasePath();
  if (!base || typeof window === 'undefined') return;
  const w = window as typeof window & { __pmuxBaseShimmed?: boolean };
  if (w.__pmuxBaseShimmed) return;
  w.__pmuxBaseShimmed = true;

  const nativeFetch = window.fetch.bind(window);
  window.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
    if (typeof input === 'string') {
      // 根相对字符串直接补前缀；绝对地址先判断是否同源，
      // 同源的绝对地址也要补前缀（跨域的保持原样）。
      // Next 自己生成的资源地址可能已带前缀，因此这里也走幂等版本。
      if (input.startsWith('/')) {
        input = withBaseOnce(input);
      } else {
        try {
          const u = new URL(input, window.location.href);
          input = withBaseSameOrigin(u, window.location.origin).href;
        } catch {
          /* 不是合法 URL：保持原样 */
        }
      }
    } else if (input instanceof URL) {
      input = withBaseSameOrigin(new URL(input.toString()), window.location.origin);
    } else if (input instanceof Request) {
      const u = new URL(input.url);
      const original = u.href;
      const patched = withBaseSameOrigin(u, window.location.origin);
      if (patched.href !== original) {
        input = new Request(patched.toString(), input);
      }
    }
    return nativeFetch(input, init);
  }) as typeof window.fetch;

  const NativeWS = window.WebSocket;
  // 用 Proxy 包装构造成员：每次调用都创建原生实例（子类化部分内建构造器
  // 在浏览器里可能不被支持），静态常量与 prototype 由 Proxy 原样透传。
  const WrappedWS = new Proxy(NativeWS, {
    construct: (target, args: [string | URL, (string | string[])?]) => {
      const [url, protocols] = args;
      return Reflect.construct(target, [resolveWebSocketTarget(url), protocols]);
    },
  });
  window.WebSocket = WrappedWS;

  const NativeES = window.EventSource;
  if (NativeES) {
    window.EventSource = new Proxy(NativeES, {
      construct: (target, args: [string | URL, (EventSourceInit)?]) => {
        const [url, init] = args;
        return Reflect.construct(target, [resolveTarget(url), init]);
      },
    });
  }
};
