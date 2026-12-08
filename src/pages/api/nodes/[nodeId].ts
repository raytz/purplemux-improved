import type { NextApiRequest, NextApiResponse } from 'next';
import { isValidNodeId, NODE_ERROR_STATUS, nodeError, toPublicNode } from '@/lib/remote-node-protocol';
import { deleteRemoteNode, updateRemoteNode, RemoteNodeValidationError } from '@/lib/remote-nodes';
import { buildNodeCookie, getRequestNodeId } from '@/lib/remote-node-cookie';
import { isSecureRequest } from '@/lib/auth';

const handler = async (req: NextApiRequest, res: NextApiResponse) => {
  res.setHeader('Cache-Control', 'no-store');
  const nodeId = req.query.nodeId;
  if (!isValidNodeId(nodeId)) {
    const error = nodeError('NODE_NOT_FOUND', 'Remote node not found');
    return res.status(NODE_ERROR_STATUS[error.code]).json({ error: error.message, code: error.code });
  }

  if (req.method === 'PATCH') {
    try {
      const node = await updateRemoteNode(nodeId, {
        name: req.body?.name,
        baseUrl: req.body?.baseUrl,
        token: req.body?.token,
      });
      return res.status(200).json({ node: toPublicNode(node) });
    } catch (error) {
      if (error instanceof RemoteNodeValidationError) {
        return res.status(NODE_ERROR_STATUS[error.code]).json({ error: error.message, code: error.code });
      }
      throw error;
    }
  }

  if (req.method === 'DELETE') {
    const deleted = await deleteRemoteNode(nodeId);
    if (!deleted) {
      const error = nodeError('NODE_NOT_FOUND', 'Remote node not found');
      return res.status(NODE_ERROR_STATUS[error.code]).json({ error: error.message, code: error.code });
    }
    const wasActive = getRequestNodeId(req) === nodeId;
    if (wasActive) {
      res.setHeader('Set-Cookie', buildNodeCookie(null, isSecureRequest(req)));
    }
    return res.status(200).json({ ok: true, wasActive });
  }

  res.setHeader('Allow', 'PATCH, DELETE');
  return res.status(405).json({ error: 'Method not allowed' });
};

export default handler;
