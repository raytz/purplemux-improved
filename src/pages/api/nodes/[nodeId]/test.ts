import type { NextApiRequest, NextApiResponse } from 'next';
import { NODE_ERROR_STATUS, isValidNodeId, nodeError } from '@/lib/remote-node-protocol';
import { getRemoteNode } from '@/lib/remote-nodes';
import { testRemoteNode } from '@/lib/remote-node-client';
import { invalidateRemoteNodeOverview } from '@/lib/remote-node-overview';

const handler = async (req: NextApiRequest, res: NextApiResponse) => {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const nodeId = req.query.nodeId;
  if (!isValidNodeId(nodeId)) {
    const error = nodeError('NODE_NOT_FOUND', 'Remote node not found');
    return res.status(NODE_ERROR_STATUS[error.code]).json({ error: error.message, code: error.code });
  }

  const node = await getRemoteNode(nodeId);
  if (!node) {
    const error = nodeError('NODE_NOT_FOUND', 'Remote node not found');
    return res.status(NODE_ERROR_STATUS[error.code]).json({ error: error.message, code: error.code });
  }

  invalidateRemoteNodeOverview(nodeId);
  return res.status(200).json(await testRemoteNode(node));
};

export default handler;
