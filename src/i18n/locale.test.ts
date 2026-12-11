import { afterEach, describe, expect, it } from 'vitest';
import { COOKIE_DOMAIN, persistLocale, STORAGE_KEY } from './locale';

describe('persistLocale cookie scoping', () => {
  const originalDocument = globalThis.document;
  const originalLocation = globalThis.location;

  afterEach(() => {
    Object.defineProperty(globalThis, 'document', {
      value: originalDocument,
      configurable: true,
      writable: true,
    });
    Object.defineProperty(globalThis, 'location', {
      value: originalLocation,
      configurable: true,
      writable: true,
    });
  });

  const mockCookieEnv = (hostname: string, protocol: 'https:' | 'http:') => {
    const writes: string[] = [];
    Object.defineProperty(globalThis, 'location', {
      value: { hostname, protocol, search: '' },
      configurable: true,
      writable: true,
    });
    Object.defineProperty(globalThis, 'document', {
      value: {
        get cookie() {
          return '';
        },
        set cookie(val: string) {
          writes.push(val);
        },
      },
      configurable: true,
      writable: true,
    });
    return writes;
  };

  it('expires host-only cookie and writes only shared .chaxus.com cookie on production subdomains', () => {
    const writes = mockCookieEnv('cordon.chaxus.com', 'https:');
    persistLocale('zh-CN');

    expect(writes).toHaveLength(2);
    expect(writes[0]).toContain(`${STORAGE_KEY}=; Path=/; Max-Age=0`);
    expect(writes[0]).not.toContain('Domain=');
    expect(writes[1]).toContain(`${STORAGE_KEY}=zh-CN`);
    expect(writes[1]).toContain(`Domain=${COOKIE_DOMAIN}`);
    expect(writes[1]).toContain('; Secure');
  });

  it('writes a single host-only cookie on localhost', () => {
    const writes = mockCookieEnv('localhost', 'http:');
    persistLocale('en');

    expect(writes).toHaveLength(1);
    expect(writes[0]).toContain(`${STORAGE_KEY}=en`);
    expect(writes[0]).not.toContain('Domain=');
    expect(writes[0]).not.toContain('; Secure');
  });
});
