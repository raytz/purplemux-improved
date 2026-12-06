import type { NextApiRequest, NextApiResponse } from 'next';
import { getCliToken } from '@/lib/cli-token';

const handler = (req: NextApiRequest, res: NextApiResponse) => {
  res.setHeader('Cache-Control', 'no-store');

  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).json({ error: 'Method not allowed' });
  }

  return res.status(200).json({ token: getCliToken() });
};

export default handler;
