import type { NextApiRequest, NextApiResponse } from 'next';
import { NODE_ERROR_STATUS, isValidNodeId, nodeError } from '@/lib/remote-node-protocol';
import { getRemoteNode } from '@/lib/remote-nodes';
import { setNodeCookie } from '@/lib/remote-node-cookie';
import { isSecureRequest } from '@/lib/auth';

const handler = async (req: NextApiRequest, res: NextApiResponse) => {
  res.setHeader('Cache-Control', 'no-store');

  if (req.method === 'POST') {
    const nodeId = req.body?.nodeId ?? null;
    if (nodeId === null) {
      setNodeCookie(res, null, isSecureRequest(req));
      return res.status(200).json({ ok: true, nodeId: null });
    }
    if (!isValidNodeId(nodeId) || !(await getRemoteNode(nodeId))) {
      const error = nodeError('NODE_NOT_FOUND', 'Remote node not found');
      return res.status(NODE_ERROR_STATUS[error.code]).json({ error: error.message, code: error.code });
    }
    setNodeCookie(res, nodeId, isSecureRequest(req));
    return res.status(200).json({ ok: true, nodeId });
  }

  res.setHeader('Allow', 'POST');
  return res.status(405).json({ error: 'Method not allowed' });
};

export default handler;
