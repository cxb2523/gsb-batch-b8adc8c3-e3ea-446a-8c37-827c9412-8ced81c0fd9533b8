import { beforeAll, describe, expect, it } from 'vitest';

import { catalogs, en, loadLocaleCatalog, localeLoaders, type MessageKey } from './messages';
import { APP_LOCALES, LOCALES } from './locale';

const PLACEHOLDER = /\{([A-Za-z_][A-Za-z0-9_]*)\}/g;

const placeholders = (text: string): string[] => {
  const found = new Set<string>();
  for (const match of text.matchAll(PLACEHOLDER)) {
    const name = match[1];
    if (name !== undefined) {
      found.add(name);
    }
  }
  return [...found].sort();
};

describe('i18n catalog', () => {
  const enKeys = Object.keys(en) as MessageKey[];

  beforeAll(async () => {
    await Promise.all(APP_LOCALES.map((code) => loadLocaleCatalog(code)));
  });

  it('registers the same eight locales as ran.chaxus.com', () => {
    expect([...APP_LOCALES].sort()).toEqual(
      ['de', 'en', 'es', 'fa', 'ja', 'ko', 'pt', 'zh-CN'].sort(),
    );
    expect(LOCALES.map((l) => l.code)).toEqual(APP_LOCALES);
    expect(Object.keys(localeLoaders).sort()).toEqual([...APP_LOCALES].sort());
    expect(Object.keys(catalogs).sort()).toEqual([...APP_LOCALES].sort());
  });

  it('keeps every locale key set identical to English', () => {
    for (const code of APP_LOCALES) {
      expect(Object.keys(catalogs[code]!).sort(), code).toEqual([...enKeys].map(String).sort());
    }
  });

  it('has non-empty values in every locale', () => {
    for (const code of APP_LOCALES) {
      for (const key of enKeys) {
        expect(catalogs[code]![key].trim().length, `${code}.${key}`).toBeGreaterThan(0);
      }
    }
  });

  it('keeps interpolation placeholders in parity with English', () => {
    for (const code of APP_LOCALES) {
      if (code === 'en') {
        continue;
      }
      for (const key of enKeys) {
        expect(placeholders(catalogs[code]![key]), `${code}.${key}`).toEqual(placeholders(en[key]));
      }
    }
  });

  it('only keeps chrome.lang* and ui.* keys', () => {
    for (const key of enKeys) {
      const ok = key.startsWith('chrome.lang') || key.startsWith('ui.');
      expect(ok, key).toBe(true);
    }
  });
});
