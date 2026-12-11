/**
 * Locale registry shared with ran.chaxus.com / chaxus.com.
 *
 * Codes are BCP-47 tags (ran docs `lang` field). Persist key is `ran-locale`
 * so a choice on cordon, atlas, or ran can travel across *.chaxus.com via a
 * cookie on `.chaxus.com` (localStorage alone is per-origin).
 */

interface LocaleDef {
  /** BCP-47 tag: dictionary key, <html lang>, cookie / localStorage value. */
  code: AppLocale;
  /** URL directory on static sites (ran / atlas). `''` = site root (English). */
  dir: '' | 'cn' | 'ja' | 'es' | 'pt' | 'ko' | 'de' | 'fa';
  /** Native label for the language menu. */
  label: string;
  /** Short chip for compact toggles. */
  short: string;
  /** Open Graph `og:locale`. */
  ogLocale: string;
  /** SpeechSynthesis / voice BCP-47 preference. */
  voice: string;
  /** Writing direction; only Persian is RTL. */
  rtl?: true;
}

type AppLocale = 'en' | 'zh-CN' | 'ja' | 'es' | 'pt' | 'ko' | 'de' | 'fa';

const STORAGE_KEY = 'ran-locale',
  LEGACY_STORAGE_KEY = 'cordon-locale',
  COOKIE_DOMAIN = '.chaxus.com',
  COOKIE_MAX_AGE = 60 * 60 * 24 * 365,
  LOCALES: readonly LocaleDef[] = [
    { code: 'zh-CN', dir: 'cn', label: '简体中文', short: '中', ogLocale: 'zh_CN', voice: 'zh-CN' },
    { code: 'en', dir: '', label: 'English', short: 'EN', ogLocale: 'en_US', voice: 'en-US' },
    { code: 'ja', dir: 'ja', label: '日本語', short: '日', ogLocale: 'ja_JP', voice: 'ja-JP' },
    { code: 'es', dir: 'es', label: 'Español', short: 'ES', ogLocale: 'es_ES', voice: 'es-ES' },
    { code: 'pt', dir: 'pt', label: 'Português', short: 'PT', ogLocale: 'pt_BR', voice: 'pt-BR' },
    { code: 'ko', dir: 'ko', label: '한국어', short: '한', ogLocale: 'ko_KR', voice: 'ko-KR' },
    { code: 'de', dir: 'de', label: 'Deutsch', short: 'DE', ogLocale: 'de_DE', voice: 'de-DE' },
    {
      code: 'fa',
      dir: 'fa',
      label: 'فارسی',
      short: 'فا',
      ogLocale: 'fa_IR',
      voice: 'fa-IR',
      rtl: true,
    },
  ],
  APP_LOCALES = LOCALES.map((l) => l.code) as readonly AppLocale[],
  isAppLocale = (value: string | null | undefined): value is AppLocale =>
    value !== null && value !== undefined && (APP_LOCALES as readonly string[]).includes(value),
  /** Map legacy cordon / shorthand codes onto the shared BCP-47 set. */
  normalizeLocale = (raw: string | null | undefined): AppLocale | null => {
    if (raw === null || raw === undefined) {
      return null;
    }
    const trimmed = raw.trim();
    if (isAppLocale(trimmed)) {
      return trimmed;
    }
    const lower = trimmed.toLowerCase();
    if (lower === 'zh' || lower === 'cn' || lower === 'zh-cn' || lower === 'zh-hans') {
      return 'zh-CN';
    }
    if (lower === 'en' || lower === 'en-us' || lower === 'en-gb') {
      return 'en';
    }
    const base = lower.split('-')[0] ?? '';
    if (isAppLocale(base)) {
      return base;
    }
    return null;
  },
  readCookie = (name: string): string | null => {
    if (typeof document === 'undefined') {
      return null;
    }
    const parts = document.cookie.split('; ');
    for (const part of parts) {
      const eq = part.indexOf('=');
      if (eq === -1) {
        continue;
      }
      if (part.slice(0, eq) === name) {
        return decodeURIComponent(part.slice(eq + 1));
      }
    }
    return null;
  },
  writeLocaleCookie = (locale: AppLocale): void => {
    if (typeof document === 'undefined') {
      return;
    }
    const secure =
      typeof location !== 'undefined' && location.protocol === 'https:' ? '; Secure' : '';
    const isSharedHost =
      typeof location !== 'undefined' &&
      (location.hostname === 'chaxus.com' || location.hostname.endsWith('.chaxus.com'));
    if (isSharedHost) {
      // Clear any legacy host-only cookie so `document.cookie` never carries duplicate `ran-locale`
      // entries when another *.chaxus.com site updates the shared `.chaxus.com` cookie.
      document.cookie = `${STORAGE_KEY}=; Path=/; Max-Age=0; SameSite=Lax${secure}`;
      document.cookie = `${STORAGE_KEY}=${encodeURIComponent(locale)}; Path=/; Domain=${COOKIE_DOMAIN}; Max-Age=${COOKIE_MAX_AGE}; SameSite=Lax${secure}`;
      return;
    }
    // Host-only write for localhost / preview deployments.
    document.cookie = `${STORAGE_KEY}=${encodeURIComponent(locale)}; Path=/; Max-Age=${COOKIE_MAX_AGE}; SameSite=Lax${secure}`;
  },
  readPersistedLocale = (): AppLocale | null => {
    try {
      const fromQuery =
        typeof location !== 'undefined' ? new URLSearchParams(location.search).get('lang') : null;
      const fromCookie = readCookie(STORAGE_KEY);
      const fromStore =
        typeof localStorage !== 'undefined' ? localStorage.getItem(STORAGE_KEY) : null;
      const fromLegacy =
        typeof localStorage !== 'undefined' ? localStorage.getItem(LEGACY_STORAGE_KEY) : null;
      return (
        normalizeLocale(fromQuery) ??
        normalizeLocale(fromCookie) ??
        normalizeLocale(fromStore) ??
        normalizeLocale(fromLegacy)
      );
    } catch {
      return null;
    }
  },
  persistLocale = (locale: AppLocale): void => {
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(STORAGE_KEY, locale);
        localStorage.removeItem(LEGACY_STORAGE_KEY);
      }
    } catch {
      /* ignore quota / private mode */
    }
    writeLocaleCookie(locale);
  },
  localeDef = (code: AppLocale): LocaleDef => LOCALES.find((l) => l.code === code) ?? LOCALES[1]!;

export type { AppLocale, LocaleDef };
export {
  APP_LOCALES,
  COOKIE_DOMAIN,
  LEGACY_STORAGE_KEY,
  LOCALES,
  STORAGE_KEY,
  isAppLocale,
  localeDef,
  normalizeLocale,
  persistLocale,
  readPersistedLocale,
};
