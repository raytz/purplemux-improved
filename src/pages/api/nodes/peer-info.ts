import type { NextApiRequest, NextApiResponse } from 'next';
import os from 'os';
import { NODE_API_VERSION } from '@/lib/remote-node-protocol';
import pkg from '../../../../package.json';

const handler = (req: NextApiRequest, res: NextApiResponse) => {
  res.setHeader('Cache-Control', 'no-store');

  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).json({ error: 'Method not allowed' });
  }

  return res.status(200).json({
    app: 'purplemux',
    version: pkg.version,
    apiVersion: NODE_API_VERSION,
    hostname: os.hostname(),
  });
};

export default handler;
