export const SUPPORTED_LOCALES = [
  'en', 'ko', 'ja', 'zh-CN', 'es', 'de', 'fr', 'pt-BR', 'zh-TW', 'ru', 'tr',
] as const;

export type TSupportedLocale = (typeof SUPPORTED_LOCALES)[number];

const supported = new Set<string>(SUPPORTED_LOCALES);

export const isSupportedLocale = (value: unknown): value is TSupportedLocale =>
  typeof value === 'string' && supported.has(value);
