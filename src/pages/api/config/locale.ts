import type { NextApiRequest, NextApiResponse } from 'next';
import { updateConfig } from '@/lib/config-store';
import { isSupportedLocale } from '@/lib/locales';

const handler = async (req: NextApiRequest, res: NextApiResponse) => {
  res.setHeader('Cache-Control', 'no-store');

  if (req.method !== 'PATCH') {
    res.setHeader('Allow', 'PATCH');
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const locale = (req.body as { locale?: unknown } | undefined)?.locale;
  if (!isSupportedLocale(locale)) {
    return res.status(400).json({ error: 'locale is invalid.' });
  }

  const saved = await updateConfig({ locale });
  return res.status(200).json({ ok: true, locale: saved.locale });
};

export default handler;
