import type { NextApiRequest, NextApiResponse } from 'next';
import { NODE_ERROR_STATUS, toPublicNode } from '@/lib/remote-node-protocol';
import { createRemoteNode, getRemoteNodesSnapshot, RemoteNodeValidationError } from '@/lib/remote-nodes';

const handler = async (req: NextApiRequest, res: NextApiResponse) => {
  res.setHeader('Cache-Control', 'no-store');

  if (req.method === 'GET') {
    const { nodes, readable } = await getRemoteNodesSnapshot();
    if (!readable) {
      return res.status(503).json({ nodes: [], error: 'Remote node registry is unreadable' });
    }
    return res.status(200).json({ nodes: nodes.map(toPublicNode) });
  }

  if (req.method === 'POST') {
    try {
      const node = await createRemoteNode({
        name: req.body?.name,
        baseUrl: req.body?.baseUrl,
        token: req.body?.token,
      });
      return res.status(201).json({ node: toPublicNode(node) });
    } catch (error) {
      if (error instanceof RemoteNodeValidationError) {
        return res.status(NODE_ERROR_STATUS[error.code]).json({ error: error.message, code: error.code });
      }
      throw error;
    }
  }

  res.setHeader('Allow', 'GET, POST');
  return res.status(405).json({ error: 'Method not allowed' });
};

export default handler;
