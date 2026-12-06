import { getConfig } from '@/lib/config-store';
import { MESSAGE_NAMESPACES } from '@/lib/message-namespaces';
import { isSupportedLocale } from '@/lib/locales';
import fs from 'fs/promises';
import path from 'path';

type TMessages = Record<string, Record<string, unknown>>;

const resolveLocale = (locale: string | undefined): string =>
  locale && isSupportedLocale(locale) ? locale : 'en';

const messagesDir = path.join(process.cwd(), 'messages');

export const loadMessagesServer = async (requestedLocale?: string): Promise<TMessages> => {
  const locale = resolveLocale(requestedLocale ?? (await getConfig()).locale);
  const entries = await Promise.all(
    MESSAGE_NAMESPACES.map(async (ns) => {
      const raw = await fs.readFile(path.join(messagesDir, locale, `${ns}.json`), 'utf-8');
      return [ns, JSON.parse(raw)] as const;
    }),
  );
  return Object.fromEntries(entries);
};
