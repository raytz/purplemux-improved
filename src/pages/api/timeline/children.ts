import type { NextApiRequest, NextApiResponse } from 'next';
import { listSessionChildren, validParentId } from '@/lib/session-children';

const handler = async (req: NextApiRequest, res: NextApiResponse) => {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).end();
  }
  const { provider, cwd, parentId, transcript } = req.query;
  if ((provider !== 'claude' && provider !== 'codex') || (cwd !== undefined && typeof cwd !== 'string') ||
      (transcript !== undefined && typeof transcript !== 'string') || (!cwd && !transcript) ||
      typeof parentId !== 'string' || !validParentId(parentId)) {
    return res.status(400).json({ error: 'invalid-session' });
  }
  try {
    return res.status(200).json(await listSessionChildren(provider, cwd ?? '', parentId, transcript));
  } catch (error) {
    if (error instanceof Error && error.message === 'invalid-parent-transcript') return res.status(400).json({ error: error.message });
    return res.status(500).json({ error: 'children-read-failed' });
  }
};

export default handler;
