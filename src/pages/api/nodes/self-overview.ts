import type { NextApiRequest, NextApiResponse } from 'next';
import { getLocalNodeSummary } from '@/lib/remote-node-overview';

const handler = async (req: NextApiRequest, res: NextApiResponse) => {
  res.setHeader('Cache-Control', 'no-store');

  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).json({ error: 'Method not allowed' });
  }

  return res.status(200).json(await getLocalNodeSummary());
};

export default handler;
