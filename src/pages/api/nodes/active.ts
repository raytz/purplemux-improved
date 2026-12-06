import type { NextApiRequest, NextApiResponse } from 'next';
import { toPublicNode } from '@/lib/remote-node-protocol';
import { lookupRemoteNode } from '@/lib/remote-nodes';
import { buildNodeCookie, getRequestNodeId } from '@/lib/remote-node-cookie';
import { isSecureRequest } from '@/lib/auth';

const handler = async (req: NextApiRequest, res: NextApiResponse) => {
  res.setHeader('Cache-Control', 'no-store');

  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const nodeId = getRequestNodeId(req);
  const lookup = nodeId ? await lookupRemoteNode(nodeId) : null;
  const node = lookup?.node ?? null;
  if (nodeId && (!lookup || lookup.readable) && !node) {
    res.setHeader('Set-Cookie', buildNodeCookie(null, isSecureRequest(req)));
  }

  return res.status(200).json({
    nodeId: node ? node.id : null,
    node: node ? toPublicNode(node) : null,
  });
};

export default handler;
