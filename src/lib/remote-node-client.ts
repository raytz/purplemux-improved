import { createLogger } from '@/lib/logger';
import type { IWorkspaceInitialData } from '@/hooks/use-workspace-store';
import type { IConfigInitialData } from '@/hooks/use-config-store';
import type { IQuickPromptsData } from '@/lib/quick-prompts-store';
import type { ISidebarItemsData } from '@/lib/sidebar-items-store';
import {
  NODE_API_VERSION,
  nodeError,
  normalizeNodeToken,
  type INodeError,
  type INodeSummary,
  type INodeTestResult,
  type IPeerInfo,
  type IRemoteNode,
  type TNodeErrorCode,
} from '@/lib/remote-node-protocol';

const log = createLogger('remote-node-client');

const DEFAULT_TIMEOUT_MS = 5000;
const OVERVIEW_TIMEOUT_MS = 1500;

export class RemoteNodeClientError extends Error {
  readonly code: TNodeErrorCode;
  readonly status?: number;

  constructor(error: INodeError, status?: number) {
    super(error.message);
    this.name = 'RemoteNodeClientError';
    this.code = error.code;
    this.status = status;
  }

  toError(): INodeError {
    return nodeError(this.code, this.message);
  }
}

type TFetch = typeof fetch;

interface IRequestOptions {
  timeoutMs?: number;
  fetchImpl?: TFetch;
  signal?: AbortSignal;
}

const isTimeoutError = (error: unknown): boolean =>
  error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError');

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const isAccessFilterRejection = (response: Response): boolean =>
  response.status === 403 && (response.headers.get('content-type') ?? '').toLowerCase().startsWith('text/plain');

// JSON 403 is also used for non-auth failures (transcript permissions, path
// checks). Only an explicit auth failure becomes NODE_AUTH_FAILED.
const isAuthFailureBody = (body: unknown): boolean => {
  if (!isRecord(body)) return false;
  return body.error === 'Unauthorized' || body.error === 'Forbidden' || body.code === 'NODE_AUTH_FAILED';
};

const requestJson = async (
  node: IRemoteNode,
  path: string,
  options: IRequestOptions = {},
): Promise<unknown> => {
  const { timeoutMs = DEFAULT_TIMEOUT_MS, fetchImpl = fetch, signal: externalSignal } = options;
  if (!normalizeNodeToken(node.token)) {
    throw new RemoteNodeClientError(
      nodeError('NODE_BAD_RESPONSE', 'Remote node token is not a valid HTTP header value'),
    );
  }
  const url = `${node.baseUrl}${path}`;
  const timeoutSignal = AbortSignal.timeout(timeoutMs);
  const signal = externalSignal ? AbortSignal.any([timeoutSignal, externalSignal]) : timeoutSignal;
  let response: Response;
  try {
    response = await fetchImpl(url, {
      method: 'GET',
      headers: {
        accept: 'application/json',
        'x-pmux-token': node.token,
      },
      redirect: 'manual',
      cache: 'no-store',
      signal,
    });
  } catch (error) {
    if (isTimeoutError(error)) {
      throw new RemoteNodeClientError(nodeError('NODE_TIMEOUT', 'Remote node timed out'));
    }
    log.warn(`request failed for ${node.id} ${path}: ${error instanceof Error ? error.message : String(error)}`);
    throw new RemoteNodeClientError(nodeError('NODE_UNREACHABLE', 'Remote node is unreachable'));
  }

  if (isAccessFilterRejection(response)) {
    throw new RemoteNodeClientError(
      nodeError('NODE_ACCESS_DENIED', 'Remote node does not allow this source address'),
      response.status,
    );
  }
  if (response.status === 401) {
    throw new RemoteNodeClientError(nodeError('NODE_AUTH_FAILED', 'Remote node rejected the token'), response.status);
  }
  if (response.status === 403) {
    const body = await response.json().catch(() => null);
    if (isAuthFailureBody(body)) {
      throw new RemoteNodeClientError(nodeError('NODE_AUTH_FAILED', 'Remote node rejected the token'), response.status);
    }
    throw new RemoteNodeClientError(nodeError('NODE_BAD_RESPONSE', 'Remote node returned 403'), response.status);
  }
  if (response.status >= 300 && response.status < 400) {
    throw new RemoteNodeClientError(nodeError('NODE_BAD_RESPONSE', 'Remote node returned a redirect'), response.status);
  }
  if (!response.ok) {
    throw new RemoteNodeClientError(nodeError('NODE_BAD_RESPONSE', `Remote node returned ${response.status}`), response.status);
  }

  try {
    return await response.json();
  } catch {
    throw new RemoteNodeClientError(nodeError('NODE_BAD_RESPONSE', 'Remote node returned invalid JSON'));
  }
};

export const fetchPeerInfo = async (
  node: IRemoteNode,
  options: IRequestOptions = {},
): Promise<IPeerInfo> => {
  let data: unknown;
  try {
    data = await requestJson(node, '/api/nodes/peer-info', options);
  } catch (error) {
    if (error instanceof RemoteNodeClientError && error.status === 404) {
      throw new RemoteNodeClientError(
        nodeError('NODE_INCOMPATIBLE', 'Remote node does not support chaining'),
        error.status,
      );
    }
    throw error;
  }
  if (!isRecord(data) || typeof data.version !== 'string' || typeof data.apiVersion !== 'number') {
    throw new RemoteNodeClientError(
      nodeError('NODE_INCOMPATIBLE', 'Remote node does not expose a valid chaining protocol'),
    );
  }
  if (data.apiVersion !== NODE_API_VERSION) {
    throw new RemoteNodeClientError(nodeError('NODE_INCOMPATIBLE', 'Remote node protocol version is not supported'));
  }
  return {
    app: typeof data.app === 'string' ? data.app : 'purplemux',
    version: data.version,
    apiVersion: data.apiVersion,
    hostname: typeof data.hostname === 'string' ? data.hostname : '',
  };
};

export const testRemoteNode = async (
  node: IRemoteNode,
  options: IRequestOptions = {},
): Promise<INodeTestResult> => {
  const startedAt = performance.now();
  try {
    const info = await fetchPeerInfo(node, options);
    return {
      ok: true,
      latencyMs: Math.round(performance.now() - startedAt),
      version: info.version,
      apiVersion: info.apiVersion,
      hostname: info.hostname,
    };
  } catch (error) {
    const normalized = error instanceof RemoteNodeClientError
      ? error.toError()
      : nodeError('NODE_UNREACHABLE', 'Remote node is unreachable');
    return {
      ok: false,
      latencyMs: Math.round(performance.now() - startedAt),
      error: normalized,
    };
  }
};

export interface IPeerInitialData {
  workspace: IWorkspaceInitialData;
  config: IConfigInitialData;
  quickPrompts: IQuickPromptsData;
  sidebarItems: ISidebarItemsData;
}

const asStringArray = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];

const normalizePeerEntries = (value: unknown): Record<string, unknown>[] =>
  Array.isArray(value) ? value.filter(isRecord) : [];

const normalizePeerWorkspace = (data: Record<string, unknown>): IWorkspaceInitialData => ({
  ...data,
  workspaces: normalizePeerEntries(data.workspaces)
    .map((item) => ({
      ...item,
      id: typeof item.id === 'string' ? item.id : '',
      name: typeof item.name === 'string' ? item.name : '',
      directories: asStringArray(item.directories),
    }))
    .filter((item) => item.id && item.name),
  groups: normalizePeerEntries(data.groups)
    .map((item) => ({
      ...item,
      id: typeof item.id === 'string' ? item.id : '',
      name: typeof item.name === 'string' ? item.name : '',
    }))
    .filter((item) => item.id && item.name),
  activeWorkspaceId: typeof data.activeWorkspaceId === 'string' ? data.activeWorkspaceId : null,
  sidebarCollapsed: data.sidebarCollapsed === true,
  sidebarWidth: typeof data.sidebarWidth === 'number' && data.sidebarWidth > 0 ? data.sidebarWidth : 220,
});

// Sidebar and quick-prompt items are rendered with direct field access
// (`item.url.startsWith(...)`); a hand-edited remote file with a missing field
// must not crash A's shell.
const normalizePeerItems = (value: unknown): Record<string, unknown>[] =>
  normalizePeerEntries(value)
    .filter((item) => typeof item.id === 'string' && item.id
      && typeof item.name === 'string'
      && typeof item.url === 'string'
      && typeof item.icon === 'string')
    .map((item) => ({ ...item, enabled: item.enabled !== false }));

const normalizePeerSidebarItems = (
  data: Record<string, unknown>,
): Record<string, unknown> => ({
  builtins: normalizePeerItems(data.builtins),
  custom: normalizePeerItems(data.custom),
  order: asStringArray(data.order),
});

const normalizePeerPrompts = (
  data: Record<string, unknown>,
): Record<string, unknown> => ({
  builtins: normalizePeerEntries(data.builtins)
    .filter((item) => typeof item.id === 'string' && item.id
      && typeof item.name === 'string'
      && typeof item.prompt === 'string'),
  custom: normalizePeerEntries(data.custom)
    .filter((item) => typeof item.id === 'string' && item.id
      && typeof item.name === 'string'
      && typeof item.prompt === 'string'),
  order: asStringArray(data.order),
});

export const fetchPeerInitialData = async (
  node: IRemoteNode,
  options: IRequestOptions = {},
): Promise<IPeerInitialData> => {
  const controller = new AbortController();
  const sharedOptions: IRequestOptions = { ...options, signal: controller.signal };
  let workspace: unknown;
  let config: unknown;
  let quickPrompts: unknown;
  let sidebarItems: unknown;
  try {
    [workspace, config, quickPrompts, sidebarItems] = await Promise.all([
      requestJson(node, '/api/workspace', sharedOptions),
      requestJson(node, '/api/config', sharedOptions),
      requestJson(node, '/api/quick-prompts', sharedOptions),
      requestJson(node, '/api/sidebar-items', sharedOptions),
    ]);
  } catch (error) {
    controller.abort();
    throw error;
  }

  if (!isRecord(workspace) || !Array.isArray(workspace.workspaces)) {
    throw new RemoteNodeClientError(nodeError('NODE_BAD_RESPONSE', 'Remote node returned invalid workspace data'));
  }
  if (workspace.groups !== undefined && !Array.isArray(workspace.groups)) {
    throw new RemoteNodeClientError(nodeError('NODE_BAD_RESPONSE', 'Remote node returned invalid workspace data'));
  }
  if (!isRecord(config) || !isRecord(quickPrompts) || !isRecord(sidebarItems)) {
    throw new RemoteNodeClientError(nodeError('NODE_BAD_RESPONSE', 'Remote node returned invalid initial data'));
  }

  return {
    workspace: normalizePeerWorkspace(workspace),
    config,
    quickPrompts: normalizePeerPrompts(quickPrompts) as unknown as IQuickPromptsData,
    sidebarItems: normalizePeerSidebarItems(sidebarItems) as unknown as ISidebarItemsData,
  };
};

export const fetchPeerConfig = async (
  node: IRemoteNode,
  options: IRequestOptions = {},
): Promise<IConfigInitialData> => {
  const data = await requestJson(node, '/api/config', options);
  if (!isRecord(data)) {
    throw new RemoteNodeClientError(nodeError('NODE_BAD_RESPONSE', 'Remote node returned invalid config'));
  }
  return data;
};

export const fetchPeerOverview = async (
  node: IRemoteNode,
  options: IRequestOptions = {},
): Promise<INodeSummary> => {
  const data = await requestJson(node, '/api/nodes/self-overview', {
    timeoutMs: OVERVIEW_TIMEOUT_MS,
    ...options,
  });
  if (!isRecord(data) || !Array.isArray(data.workspaces) || !Array.isArray(data.groups)) {
    throw new RemoteNodeClientError(nodeError('NODE_BAD_RESPONSE', 'Remote node returned invalid overview'));
  }
  const counts = isRecord(data.counts) ? data.counts : {};
  return {
    id: node.id,
    name: node.name,
    hostname: typeof data.hostname === 'string' ? data.hostname : undefined,
    online: true,
    version: typeof data.version === 'string' ? data.version : undefined,
    apiVersion: typeof data.apiVersion === 'number' ? data.apiVersion : undefined,
    workspaces: data.workspaces.filter(isRecord).map((item) => ({
      id: typeof item.id === 'string' ? item.id : '',
      name: typeof item.name === 'string' ? item.name : '',
      groupId: typeof item.groupId === 'string' ? item.groupId : null,
    })).filter((item) => item.id && item.name),
    groups: data.groups.filter(isRecord).map((item) => ({
      id: typeof item.id === 'string' ? item.id : '',
      name: typeof item.name === 'string' ? item.name : '',
    })).filter((item) => item.id && item.name),
    counts: {
      busy: typeof counts.busy === 'number' ? counts.busy : 0,
      waiting: typeof counts.waiting === 'number' ? counts.waiting : 0,
    },
  };
};
