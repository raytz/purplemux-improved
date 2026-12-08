import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import { nanoid } from 'nanoid';
import { createLogger } from '@/lib/logger';
import {
  MAX_REMOTE_NODES,
  isValidNodeId,
  normalizeNodeBaseUrl,
  normalizeNodeName,
  normalizeNodeToken,
  nodeError,
  type INodeError,
  type IRemoteNode,
  type IRemoteNodesData,
} from '@/lib/remote-node-protocol';

const log = createLogger('remote-nodes');

const BASE_DIR = path.join(os.homedir(), '.purplemux');
const NODES_FILE = path.join(BASE_DIR, 'remote-nodes.json');

const g = globalThis as unknown as {
  __ptRemoteNodes?: IRemoteNodesData;
  __ptRemoteNodesLock?: Promise<void>;
};

if (!g.__ptRemoteNodesLock) g.__ptRemoteNodesLock = Promise.resolve();

const withLock = async <T>(fn: () => Promise<T>): Promise<T> => {
  let release: () => void;
  const next = new Promise<void>((resolve) => {
    release = resolve;
  });
  const previous = g.__ptRemoteNodesLock!;
  g.__ptRemoteNodesLock = next;
  await previous;
  try {
    return await fn();
  } finally {
    release!();
  }
};

export class RemoteNodeValidationError extends Error {
  readonly code: INodeError['code'];

  constructor(error: INodeError) {
    super(error.message);
    this.name = 'RemoteNodeValidationError';
    this.code = error.code;
  }
}

export class RemoteNodeStorageError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'RemoteNodeStorageError';
  }
}

const emptyData = (): IRemoteNodesData => ({
  version: 1,
  nodes: [],
  updatedAt: new Date().toISOString(),
});

// A token that is invalid as an HTTP header value is kept as-is: dropping the node
// at read time would silently fall back to the local instance. The proxy turns the
// invalid header into NODE_BAD_RESPONSE / a node-* WebSocket close instead.
const normalizeStoredToken = (value: unknown): string | null =>
  typeof value === 'string' ? value.trim() : null;

const normalizeStoredNode = (value: unknown): IRemoteNode | null => {
  if (!value || typeof value !== 'object') return null;
  const raw = value as Record<string, unknown>;
  const id = typeof raw.id === 'string' ? raw.id : '';
  const name = normalizeNodeName(raw.name);
  const baseUrl = normalizeNodeBaseUrl(raw.baseUrl);
  const token = normalizeStoredToken(raw.token);
  if (!isValidNodeId(id) || !name || !baseUrl || token === null) return null;
  return {
    id,
    name,
    baseUrl,
    token,
    createdAt: typeof raw.createdAt === 'string' ? raw.createdAt : new Date().toISOString(),
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : new Date().toISOString(),
  };
};

const parseData = (raw: string): IRemoteNodesData | null => {
  try {
    const parsed = JSON.parse(raw) as { nodes?: unknown };
    if (!Array.isArray(parsed.nodes)) return null;
    const nodes = parsed.nodes.map(normalizeStoredNode).filter((node): node is IRemoteNode => node !== null);
    return { version: 1, nodes, updatedAt: new Date().toISOString() };
  } catch {
    return null;
  }
};

interface IReadResult {
  data: IRemoteNodesData;
  /** False when the file exists but could not be read; callers must not persist over it. */
  readable: boolean;
}

const readData = async (): Promise<IReadResult> => {
  const cached = g.__ptRemoteNodes;
  if (cached) return { data: cached, readable: true };

  const publish = (data: IRemoteNodesData) => {
    if (g.__ptRemoteNodes === cached) g.__ptRemoteNodes = data;
  };

  let raw: string;
  try {
    raw = await fs.readFile(NODES_FILE, 'utf-8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      const empty = emptyData();
      publish(empty);
      return { data: empty, readable: true };
    }
    log.warn(`failed to read remote-nodes.json: ${(error as Error).message}`);
    return { data: emptyData(), readable: false };
  }

  const data = parseData(raw);
  if (!data) {
    log.warn('remote-nodes.json is invalid; preserving a backup and starting empty');
    const backup = `${NODES_FILE}.bak`;
    await fs.copyFile(NODES_FILE, backup)
      .then(() => fs.chmod(backup, 0o600))
      .catch(() => {});
    const empty = emptyData();
    publish(empty);
    return { data: empty, readable: true };
  }

  publish(data);
  return { data, readable: true };
};

const readWritableData = async (): Promise<IRemoteNodesData> => {
  const { data, readable } = await readData();
  if (!readable) throw new RemoteNodeStorageError('remote-nodes.json is unreadable; refusing to overwrite it');
  return data;
};

const writeData = async (data: IRemoteNodesData): Promise<void> => {
  await fs.mkdir(BASE_DIR, { recursive: true });
  const tmp = `${NODES_FILE}.tmp`;
  const serialized = JSON.stringify(data, null, 2);
  try {
    await fs.writeFile(tmp, serialized, { mode: 0o600 });
    await fs.chmod(tmp, 0o600).catch(() => {});
    await fs.rename(tmp, NODES_FILE);
  } catch (error) {
    await fs.unlink(tmp).catch(() => {});
    throw error;
  }
  g.__ptRemoteNodes = data;
};

const requireName = (value: unknown): string => {
  const name = normalizeNodeName(value);
  if (!name) throw new RemoteNodeValidationError(nodeError('NODE_INVALID_NAME', 'Invalid node name'));
  return name;
};

const requireBaseUrl = (value: unknown): string => {
  const baseUrl = normalizeNodeBaseUrl(value);
  if (!baseUrl) throw new RemoteNodeValidationError(nodeError('NODE_INVALID_URL', 'Invalid node URL'));
  return baseUrl;
};

const requireToken = (value: unknown): string => {
  const token = normalizeNodeToken(value);
  if (!token) throw new RemoteNodeValidationError(nodeError('NODE_INVALID_TOKEN', 'Invalid node token'));
  return token;
};

export interface IRemoteNodesSnapshot {
  nodes: IRemoteNode[];
  /** False when the registry could not be read; the node list is not authoritative. */
  readable: boolean;
}

export const getRemoteNodesSnapshot = async (): Promise<IRemoteNodesSnapshot> => {
  const { data, readable } = await readData();
  return { nodes: data.nodes.slice(), readable };
};

export const listRemoteNodes = async (): Promise<IRemoteNode[]> => (await readData()).data.nodes.slice();

export interface IRemoteNodeLookup {
  node: IRemoteNode | null;
  /** False when the registry could not be read, so absence of a node is not conclusive. */
  readable: boolean;
}

export const lookupRemoteNode = async (id: string | null | undefined): Promise<IRemoteNodeLookup> => {
  if (!id) return { node: null, readable: true };
  const { data, readable } = await readData();
  return { node: data.nodes.find((node) => node.id === id) ?? null, readable };
};

export const getRemoteNode = async (id: string | null | undefined): Promise<IRemoteNode | null> =>
  (await lookupRemoteNode(id)).node;

export const createRemoteNode = async (input: {
  name: unknown;
  baseUrl: unknown;
  token: unknown;
}): Promise<IRemoteNode> =>
  withLock(async () => {
    const name = requireName(input.name);
    const baseUrl = requireBaseUrl(input.baseUrl);
    const token = requireToken(input.token);
    const data = await readWritableData();
    if (data.nodes.length >= MAX_REMOTE_NODES) {
      throw new RemoteNodeValidationError(nodeError('NODE_LIMIT_REACHED', `At most ${MAX_REMOTE_NODES} remote nodes are allowed`));
    }

    const now = new Date().toISOString();
    const node: IRemoteNode = {
      id: `node_${nanoid(12)}`,
      name,
      baseUrl,
      token,
      createdAt: now,
      updatedAt: now,
    };
    const next: IRemoteNodesData = {
      version: 1,
      nodes: [...data.nodes, node],
      updatedAt: now,
    };
    await writeData(next);
    return node;
  });

export const updateRemoteNode = async (
  id: string,
  updates: { name?: unknown; baseUrl?: unknown; token?: unknown },
): Promise<IRemoteNode> =>
  withLock(async () => {
    const data = await readWritableData();
    const index = data.nodes.findIndex((node) => node.id === id);
    if (index < 0) throw new RemoteNodeValidationError(nodeError('NODE_NOT_FOUND', 'Remote node not found'));

    const current = data.nodes[index];
    const now = new Date().toISOString();
    const keepExistingToken = updates.token === undefined
      || (typeof updates.token === 'string' && updates.token.trim() === '');
    const nextNode: IRemoteNode = {
      ...current,
      name: updates.name === undefined ? current.name : requireName(updates.name),
      baseUrl: updates.baseUrl === undefined ? current.baseUrl : requireBaseUrl(updates.baseUrl),
      token: keepExistingToken ? current.token : requireToken(updates.token),
      updatedAt: now,
    };
    const nextNodes = data.nodes.slice();
    nextNodes[index] = nextNode;
    await writeData({ version: 1, nodes: nextNodes, updatedAt: now });
    return nextNode;
  });

export const deleteRemoteNode = async (id: string): Promise<boolean> =>
  withLock(async () => {
    const data = await readWritableData();
    const nextNodes = data.nodes.filter((node) => node.id !== id);
    if (nextNodes.length === data.nodes.length) return false;
    const now = new Date().toISOString();
    await writeData({ version: 1, nodes: nextNodes, updatedAt: now });
    return true;
  });
