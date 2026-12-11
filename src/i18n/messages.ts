/**
 * Cordon UI catalogs — eight locales aligned with ran.chaxus.com.
 * English is the key source of truth and is bundled eagerly; the other seven locales load on demand
 * so initial boot only transfers English plus the user's active language.
 */
import en, { type MessageKey } from './locales/en';
import type { AppLocale } from './locale';

type MessageCatalog = Record<MessageKey, string>;

const localeLoaders: Record<AppLocale, () => Promise<MessageCatalog>> = {
  en: async () => en as MessageCatalog,
  'zh-CN': () => import('./locales/zh-CN').then((m) => m.default),
  ja: () => import('./locales/ja').then((m) => m.default),
  es: () => import('./locales/es').then((m) => m.default),
  pt: () => import('./locales/pt').then((m) => m.default),
  ko: () => import('./locales/ko').then((m) => m.default),
  de: () => import('./locales/de').then((m) => m.default),
  fa: () => import('./locales/fa').then((m) => m.default),
};

/** Synchronously available catalogs (always includes English; non-English locales populate as loaded). */
const catalogs: Partial<Record<AppLocale, MessageCatalog>> = {
  en: en as MessageCatalog,
};

const pendingLoads = new Map<AppLocale, Promise<MessageCatalog>>();

const loadLocaleCatalog = (locale: AppLocale): Promise<MessageCatalog> => {
  const cached = catalogs[locale];
  if (cached !== undefined) {
    return Promise.resolve(cached);
  }
  const existing = pendingLoads.get(locale);
  if (existing !== undefined) {
    return existing;
  }
  const promise = localeLoaders[locale]()
    .then((catalog) => {
      catalogs[locale] = catalog;
      pendingLoads.delete(locale);
      return catalog;
    })
    .catch((err) => {
      pendingLoads.delete(locale);
      throw err;
    });
  pendingLoads.set(locale, promise);
  return promise;
};

export type { MessageKey, MessageCatalog };
export { en, catalogs, localeLoaders, loadLocaleCatalog };
