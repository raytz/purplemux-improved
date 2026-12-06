import type { NextApiRequest, NextApiResponse } from 'next';
import { NODE_API_VERSION } from '@/lib/remote-node-protocol';
import pkg from '../../../package.json';

const handler = (_req: NextApiRequest, res: NextApiResponse) => {
  res.json({ app: 'purplemux', version: pkg.version, apiVersion: NODE_API_VERSION });
};

export default handler;
