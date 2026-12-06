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
]);

const isBlockedNodeHost = (hostname: string): boolean =>
  BLOCKED_NODE_HOSTS.has(hostname.toLowerCase());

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
  if (/[\x00-\x1f\x7f]/.test(trimmed)) return null;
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
]);

const LOCAL_ONLY_API_PREFIXES = [
  '/api/auth/',
  '/api/nodes/',
  '/api/push/',
  '/api/tailscale/',
  '/api/cli/',
];

export const isLocalOnlyApiPath = (pathname: string): boolean => {
  if (LOCAL_ONLY_API_EXACT.has(pathname)) return true;
  return LOCAL_ONLY_API_PREFIXES.some((prefix) => pathname.startsWith(prefix));
};

export const isRemoteProxyPath = (pathname: string): boolean =>
  pathname.startsWith('/api/') && !isLocalOnlyApiPath(pathname);

export const REMOTE_PROXY_WS_PATHS = new Set([
  '/api/terminal',
  '/api/timeline',
  '/api/sync',
  '/api/status',
]);

export const isRemoteProxyWsPath = (pathname: string): boolean =>
  REMOTE_PROXY_WS_PATHS.has(pathname);
