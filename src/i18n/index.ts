/**
 * App i18n on top of ranuts/i18n.
 * Shared `ran-locale` key + `.chaxus.com` cookie so locale syncs with atlas / ran.
 */
import { type MessageKey, catalogs, en, loadLocaleCatalog, type MessageCatalog } from './messages';
import {
  APP_LOCALES,
  LOCALES,
  STORAGE_KEY,
  type AppLocale,
  isAppLocale,
  localeDef,
  persistLocale,
  readPersistedLocale,
} from './locale';
import { type I18nCore, type TranslateParams, createI18n, useI18n } from 'ranuts/i18n';

interface InitI18nOptions {
  /** Extra keys merged after the shared catalog, per locale. */
  messages?: Partial<Record<AppLocale, Partial<MessageCatalog> & Record<string, string>>>;
}

interface MessageCatalogWriter {
  addMessages: (locale: string, messages: Readonly<Record<string, string>>) => void;
}

let started = false;
const extraMessagesByLocale: Partial<Record<AppLocale, Record<string, string>>> = {};
const catalogReadyListeners = new Set<(locale: string) => void>();

const freshRecord = (): MessageCatalog => {
    const blank = {} as MessageCatalog;
    return blank;
  },
  copyMessageMap = (
    base: Readonly<Record<string, string>>,
    extra?: Readonly<Record<string, string>>,
  ): MessageCatalog => {
    const out = freshRecord();
    Object.assign(out, base);
    if (extra !== undefined) {
      Object.assign(out, extra);
    }
    return out;
  },
  syncDocumentLang = (locale: string): void => {
    if (typeof document === 'undefined') {
      return;
    }
    const code = isAppLocale(locale) ? locale : 'en';
    const def = localeDef(code);
    document.documentElement.lang = def.code;
    document.documentElement.dir = def.rtl ? 'rtl' : 'ltr';
  },
  storeExtraMessages = (opts: InitI18nOptions): void => {
    if (opts.messages === undefined) {
      return;
    }
    for (const code of APP_LOCALES) {
      const extra = opts.messages[code];
      if (extra !== undefined) {
        extraMessagesByLocale[code] = { ...extraMessagesByLocale[code], ...extra };
      }
    }
  },
  applyExtraMessages = (core: MessageCatalogWriter, opts: InitI18nOptions): void => {
    storeExtraMessages(opts);
    if (opts.messages === undefined) {
      return;
    }
    for (const code of APP_LOCALES) {
      const extra = opts.messages[code];
      if (extra !== undefined) {
        core.addMessages(code, extra);
      }
    }
  },
  buildMessages = (opts: InitI18nOptions): Record<AppLocale, MessageCatalog> => {
    storeExtraMessages(opts);
    const out = {} as Record<AppLocale, MessageCatalog>;
    for (const code of APP_LOCALES) {
      const base = catalogs[code] ?? en;
      out[code] = copyMessageMap(base, extraMessagesByLocale[code]);
    }
    return out;
  },
  notifyCatalogReady = (locale: AppLocale): void => {
    for (const fn of catalogReadyListeners) {
      fn(locale);
    }
  },
  ensureLocaleLoaded = (locale: AppLocale): void => {
    if (locale === 'en' || catalogs[locale] !== undefined) {
      return;
    }
    void loadLocaleCatalog(locale)
      .then((catalog) => {
        const core = getI18n();
        if (core === null) {
          return;
        }
        core.addMessages(locale, copyMessageMap(catalog, extraMessagesByLocale[locale]));
        if (core.getLocale() === locale) {
          syncDocumentLang(locale);
          notifyCatalogReady(locale);
        }
      })
      .catch(() => {
        // Keep English fallback if a lazy locale chunk fails to load offline.
      });
  },
  initAppI18n = (opts: InitI18nOptions = {}): I18nCore<MessageCatalog> => {
    if (started) {
      const existing = useI18n<MessageCatalog>();
      if (existing !== null) {
        applyExtraMessages(existing, opts);
        return existing;
      }
    }
    const preferred = readPersistedLocale();
    const instance = createI18n<MessageCatalog>({
      detectNavigator: preferred === null,
      fallbackLocale: 'en',
      ...(preferred !== null ? { locale: preferred } : {}),
      messages: buildMessages(opts),
      persist: true,
      storageKey: STORAGE_KEY,
    });
    started = true;
    const resolved = instance.getLocale();
    const active: AppLocale = isAppLocale(resolved) ? resolved : 'en';
    persistLocale(active);
    syncDocumentLang(active);
    ensureLocaleLoaded(active);
    instance.onChange((next) => {
      if (isAppLocale(next)) {
        persistLocale(next);
        ensureLocaleLoaded(next);
      }
      syncDocumentLang(next);
    });
    return instance;
  },
  getI18n = (): I18nCore<MessageCatalog> | null => useI18n<MessageCatalog>(),
  interpolate = (template: string, params?: TranslateParams): string => {
    if (params === undefined) {
      return template;
    }
    return template.replace(/\{\{|\}\}|\{(\w+)\}/g, (match, name: string | undefined) => {
      if (match === '{{') {
        return '{';
      }
      if (match === '}}') {
        return '}';
      }
      const value = name !== undefined ? params[name] : undefined;
      return value != null ? String(value) : match;
    });
  },
  translate = (key: MessageKey, params?: TranslateParams): string => {
    const core = getI18n();
    if (core !== null) {
      return core.t(key, params);
    }
    return interpolate(en[key], params);
  },
  /** Look up a key in a specific catalog (used for TTS English fallback). */
  translateFor = (locale: AppLocale, key: MessageKey, params?: TranslateParams): string => {
    const catalog = catalogs[locale] ?? en;
    return interpolate(catalog[key] ?? en[key], params);
  },
  getLocale = (): AppLocale => {
    const loc = getI18n()?.getLocale() ?? readPersistedLocale() ?? 'en';
    return isAppLocale(loc) ? loc : 'en';
  },
  setLocale = (locale: AppLocale): void => {
    ensureLocaleLoaded(locale);
    getI18n()?.setLocale(locale);
    persistLocale(locale);
  },
  silentUnsubscribe = (): void => {
    /* No-op unsubscribe */
  },
  onLocaleChange = (fn: (locale: string) => void): (() => void) => {
    const core = getI18n();
    if (core === null) {
      return silentUnsubscribe;
    }
    catalogReadyListeners.add(fn);
    const unsubCore = core.onChange(fn);
    return (): void => {
      catalogReadyListeners.delete(fn);
      unsubCore();
    };
  };

export type { AppLocale, MessageKey, MessageCatalog, InitI18nOptions };
export {
  APP_LOCALES,
  LOCALES,
  STORAGE_KEY,
  catalogs,
  en,
  getI18n,
  getLocale,
  initAppI18n,
  isAppLocale,
  localeDef,
  onLocaleChange,
  setLocale,
  translate,
  translateFor,
};
export { createAppVoice } from './voice';
export type { AppVoice, SpeakOptions } from './voice';
