import type { NextApiRequest, NextApiResponse } from 'next';
import { NODE_COOKIE, isValidNodeId } from '@/lib/remote-node-protocol';

export const getRequestNodeId = (req: Pick<NextApiRequest, 'cookies'>): string | null => {
  const value = req.cookies[NODE_COOKIE];
  return isValidNodeId(value) ? value : null;
};

export const buildNodeCookie = (nodeId: string | null, secure: boolean): string => {
  const parts = [
    nodeId ? `${NODE_COOKIE}=${nodeId}` : `${NODE_COOKIE}=`,
    'HttpOnly',
    'SameSite=Lax',
    'Path=/',
    nodeId ? 'Max-Age=31536000' : 'Max-Age=0',
  ];
  if (secure) parts.push('Secure');
  return parts.join('; ');
};

export const setNodeCookie = (res: NextApiResponse, nodeId: string | null, secure: boolean): void => {
  res.setHeader('Set-Cookie', buildNodeCookie(nodeId, secure));
};
