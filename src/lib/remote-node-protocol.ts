export const NODE_API_VERSION = 1;
export const NODE_COOKIE = 'pmux-node';
export const MAX_REMOTE_NODES = 32;

export const NODE_ID_PATTERN = /^node_[A-Za-z0-9_-]{8,32}$/;
export const NODE_NAME_MAX_LENGTH = 64;
export const NODE_TOKEN_MAX_LENGTH = 512;

export type TNodeErrorCode =
  | 'NODE_NOT_FOUND'
  | 'NODE_INVALID_URL'
  | 'NODE_INVALID_NAME'
  | 'NODE_INVALID_TOKEN'
  | 'NODE_LIMIT_REACHED'
  | 'NODE_UNREACHABLE'
  | 'NODE_TIMEOUT'
  | 'NODE_AUTH_FAILED'
  | 'NODE_ACCESS_DENIED'
  | 'NODE_INCOMPATIBLE'
  | 'NODE_BAD_RESPONSE';

export interface INodeError {
  code: TNodeErrorCode;
  message: string;
}

export interface IRemoteNode {
  id: string;
  name: string;
  baseUrl: string;
  token: string;
  createdAt: string;
  updatedAt: string;
}

export interface IRemoteNodePublic {
  id: string;
  name: string;
  baseUrl: string;
  hasToken: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface IRemoteNodesData {
  version: 1;
  nodes: IRemoteNode[];
  updatedAt: string;
}

export interface INodeSummary {
  id: string | null;
  name: string;
  hostname?: string;
  online: boolean;
  version?: string;
  apiVersion?: number;
  workspaces: { id: string; name: string; groupId?: string | null }[];
  groups: { id: string; name: string }[];
  counts: { busy: number; waiting: number };
  error?: INodeError;
}

export interface INodesOverview {
  local: INodeSummary;
  nodes: INodeSummary[];
}

export interface IPeerInfo {
  app: string;
  version: string;
  apiVersion: number;
  hostname: string;
}

export interface INodeTestResult {
  ok: boolean;
  latencyMs: number;
  version?: string;
  apiVersion?: number;
  hostname?: string;
  error?: INodeError;
}

export const NODE_ERROR_STATUS: Record<TNodeErrorCode, number> = {
  NODE_NOT_FOUND: 404,
  NODE_INVALID_URL: 400,
  NODE_INVALID_NAME: 400,
  NODE_INVALID_TOKEN: 400,
  NODE_LIMIT_REACHED: 409,
  NODE_UNREACHABLE: 502,
  NODE_TIMEOUT: 504,
  NODE_AUTH_FAILED: 502,
  NODE_ACCESS_DENIED: 502,
  NODE_INCOMPATIBLE: 502,
  NODE_BAD_RESPONSE: 502,
};

export const isNodeErrorCode = (value: unknown): value is TNodeErrorCode =>
  typeof value === 'string' && value in NODE_ERROR_STATUS;

export const nodeError = (code: TNodeErrorCode, message: string): INodeError => ({ code, message });

export const toPublicNode = (node: IRemoteNode): IRemoteNodePublic => ({
  id: node.id,
  name: node.name,
  baseUrl: node.baseUrl,
  hasToken: Boolean(node.token),
  createdAt: node.createdAt,
  updatedAt: node.updatedAt,
});

export const isValidNodeId = (value: unknown): value is string =>
  typeof value === 'string' && NODE_ID_PATTERN.test(value);

export const REMOTE_CONFIG_KEYS = [
  'appTheme',
  'terminalTheme',
  'customCSS',
  'regionTypography',
  'fontSize',
  'lineHeight',
  'lineHeightCustom',
  'terminalKeyBar',
] as const;

export const stripRemoteConfigFields = <T extends Record<string, unknown>>(value: T): Record<string, unknown> => {
  const result: Record<string, unknown> = { ...value };
  for (const key of REMOTE_CONFIG_KEYS) {
    delete result[key];
  }
  delete result.updatedAt;
  delete result.remote;
  delete result.localBase;
  return result;
};

export const projectRemoteConfig = (value: unknown): Record<string, unknown> => {
  if (!value || typeof value !== 'object') return {};
  const source = value as Record<string, unknown>;
  const projected: Record<string, unknown> = {};
  for (const key of REMOTE_CONFIG_KEYS) {
    if (source[key] !== undefined) projected[key] = source[key];
  }
  if (typeof source.updatedAt === 'string') projected.updatedAt = source.updatedAt;
  return projected;
};

/** Marks a payload that only carries the remote node's appearance settings. */
export const REMOTE_CONFIG_MARKER = 'remote';

export const markRemoteConfig = (value: unknown): Record<string, unknown> => ({
  ...projectRemoteConfig(value),
  [REMOTE_CONFIG_MARKER]: true,
});

export const normalizeNodeBaseUrl = (value: unknown): string | null => {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed) return null;

  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    return null;
  }

  if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
  if (url.username || url.password) return null;
  if (url.search || url.hash) return null;
  if (url.pathname !== '/' && url.pathname !== '') return null;
  if (!url.hostname) return null;
  if (isBlockedNodeHost(url.hostname)) return null;
  return url.origin;
};

const BLOCKED_NODE_HOSTS = new Set([
  '169.254.169.254',
  'metadata.google.internal',
  'fd00:ec2::254',
]);

const parseIPv6Groups = (value: string): number[] | null => {
  const halves = value.split('::');
  if (halves.length > 2) return null;
  const toGroups = (part: string): number[] | null => {
    if (!part) return [];
    const chunks = part.split(':');
    const groups: number[] = [];
    for (let index = 0; index < chunks.length; index += 1) {
      const chunk = chunks[index];
      if (chunk.includes('.')) {
        if (index !== chunks.length - 1) return null;
        const octets = chunk.split('.').map(Number);
        if (octets.length !== 4 || octets.some((octet) => !Number.isInteger(octet) || octet < 0 || octet > 255)) {
          return null;
        }
        groups.push((octets[0] << 8) | octets[1], (octets[2] << 8) | octets[3]);
        continue;
      }
      if (!/^[0-9a-f]{1,4}$/i.test(chunk)) return null;
      groups.push(Number.parseInt(chunk, 16));
    }
    return groups;
  };
  const head = toGroups(halves[0]);
  const tail = halves.length === 2 ? toGroups(halves[1]) : [];
  if (!head || !tail) return null;
  if (halves.length === 1) return head.length === 8 ? head : null;
  const missing = 8 - head.length - tail.length;
  if (missing < 0) return null;
  return [...head, ...Array(missing).fill(0), ...tail];
};

// The mapped spellings `::ffff:169.254.169.254` / `::ffff:a9fe:a9fe`,
// `::ffff:0:169.254.169.254` (IPv4-translated) and `64:ff9b::169.254.169.254`
// (NAT64) all reach the same endpoint as the blocked IPv4 metadata address.
const mappedIPv4Address = (host: string): string | null => {
  const groups = parseIPv6Groups(host);
  if (!groups) return null;
  const isMapped = groups.slice(0, 5).every((group) => group === 0) && groups[5] === 0xffff;
  const isTranslated = groups.slice(0, 4).every((group) => group === 0)
    && groups[4] === 0xffff && groups[5] === 0;
  const isNat64 = groups[0] === 0x64 && groups[1] === 0xff9b
    && groups.slice(2, 6).every((group) => group === 0);
  if (!isMapped && !isTranslated && !isNat64) return null;
  return `${groups[6] >> 8}.${groups[6] & 0xff}.${groups[7] >> 8}.${groups[7] & 0xff}`;
};

const isBlockedNodeHost = (hostname: string): boolean => {
  // `new URL()` keeps a trailing dot on FQDNs (`metadata.google.internal.`), so
  // the blocklist comparison must strip it first.
  const host = hostname.toLowerCase().replace(/^\[/, '').replace(/\]$/, '').replace(/\.+$/, '');
  if (BLOCKED_NODE_HOSTS.has(host)) return true;
  const mapped = mappedIPv4Address(host);
  return mapped !== null && BLOCKED_NODE_HOSTS.has(mapped);
};

export const normalizeNodeName = (value: unknown): string | null => {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > NODE_NAME_MAX_LENGTH) return null;
  if (/[\x00-\x1f\x7f]/.test(trimmed)) return null;
  return trimmed;
};

export const normalizeNodeToken = (value: unknown): string | null => {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > NODE_TOKEN_MAX_LENGTH) return null;
  if (!/^[\t\x20-\x7e\x80-\xff]*$/.test(trimmed)) return null;
  return trimmed;
};

const LOCAL_ONLY_API_EXACT = new Set([
  '/api/auth',
  '/api/nodes',
  '/api/messages',
  '/api/manifest',
  '/api/health',
  '/api/install',
  '/api/browser-storage',
  '/api/app-update',
  '/api/push',
  '/api/tailscale',
  '/api/cli',
  '/api/status/hook',
  '/api/status/statusline',
  '/api/config/locale',
  '/api/tmux/reset',
  '/api/preflight/local-runtime',
  // Keybindings are per-machine UI configuration, like browser storage and the
  // locale endpoint; editing them must change A, not the remote node.
  '/api/keybindings',
  // Read by the Codex launcher on the instance that runs the agent; the response
  // contains that instance's codexEnvironment and must never reach A's browser.
  '/api/codex/launch-args',
]);

const LOCAL_ONLY_API_PREFIXES = [
  '/api/auth/',
  '/api/nodes/',
  '/api/push/',
  '/api/tailscale/',
  '/api/cli/',
];

export const canonicalizeApiPath = (pathname: string): string | null => {
  if (!pathname.startsWith('/')) return null;
  if (/%2f|%5c|%00|[\\\x00]/i.test(pathname)) return null;
  if (/(?:^|\/)(?:\.|%2e){1,2}(?:\/|$)/i.test(pathname)) return null;
  const collapsed = pathname.replace(/\/{2,}/g, '/');
  return collapsed.length > 1 ? collapsed.replace(/\/+$/, '') : collapsed;
};

export const isLocalOnlyApiPath = (pathname: string): boolean => {
  const canonical = canonicalizeApiPath(pathname);
  if (!canonical) return false;
  if (LOCAL_ONLY_API_EXACT.has(canonical)) return true;
  return LOCAL_ONLY_API_PREFIXES.some((prefix) => canonical.startsWith(prefix));
};

export const isRemoteProxyPath = (pathname: string): boolean => {
  const canonical = canonicalizeApiPath(pathname);
  if (!canonical) return false;
  return canonical.startsWith('/api/') && !isLocalOnlyApiPath(canonical);
};

export const REMOTE_PROXY_WS_PATHS = new Set([
  '/api/terminal',
  '/api/timeline',
  '/api/sync',
  '/api/status',
]);

export const isRemoteProxyWsPath = (pathname: string): boolean => {
  const canonical = canonicalizeApiPath(pathname);
  return canonical !== null && REMOTE_PROXY_WS_PATHS.has(canonical);
};
