import type { NextApiRequest, NextApiResponse } from 'next';
import { NODE_ERROR_STATUS, isValidNodeId, nodeError } from '@/lib/remote-node-protocol';
import { getRemoteNode } from '@/lib/remote-nodes';
import { fetchPeerInfo, RemoteNodeClientError } from '@/lib/remote-node-client';
import { setNodeCookie } from '@/lib/remote-node-cookie';
import { isSecureRequest } from '@/lib/auth';

const SELECT_PEER_TIMEOUT_MS = 1500;

const handler = async (req: NextApiRequest, res: NextApiResponse) => {
  res.setHeader('Cache-Control', 'no-store');

  if (req.method === 'POST') {
    const nodeId = req.body?.nodeId ?? null;
    if (nodeId === null) {
      setNodeCookie(res, null, isSecureRequest(req));
      return res.status(200).json({ ok: true, nodeId: null });
    }
    const node = isValidNodeId(nodeId) ? await getRemoteNode(nodeId) : null;
    if (!node) {
      const error = nodeError('NODE_NOT_FOUND', 'Remote node not found');
      return res.status(NODE_ERROR_STATUS[error.code]).json({ error: error.message, code: error.code });
    }
    try {
      await fetchPeerInfo(node, { timeoutMs: SELECT_PEER_TIMEOUT_MS });
    } catch (error) {
      if (error instanceof RemoteNodeClientError
        && (error.code === 'NODE_INCOMPATIBLE' || error.code === 'NODE_BAD_RESPONSE')) {
        const incompatible = error.toError();
        return res
          .status(NODE_ERROR_STATUS[incompatible.code])
          .json({ error: incompatible.message, code: incompatible.code });
      }
      // An unreachable node can still be selected to show its offline page.
    }
    setNodeCookie(res, nodeId, isSecureRequest(req));
    return res.status(200).json({ ok: true, nodeId });
  }

  res.setHeader('Allow', 'POST');
  return res.status(405).json({ error: 'Method not allowed' });
};

export default handler;
