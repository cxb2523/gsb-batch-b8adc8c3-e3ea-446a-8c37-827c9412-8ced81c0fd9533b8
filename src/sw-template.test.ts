import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

// Run scripts/sw-template.js against fake self / caches / fetch; assert only what ends up in the cache
const template = readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), '../scripts/sw-template.js'),
  'utf8',
);

type Handler = (event: {
  request: Request;
  respondWith(p: Promise<Response>): void;
  waitUntil(p: Promise<unknown>): void;
}) => void;

const loadWorker = (respond: (url: string) => Response) => {
  const store = new Map<string, Map<string, Response>>();
  const caches = {
    open: async (name: string) => {
      if (!store.has(name)) store.set(name, new Map());
      const c = store.get(name)!;
      return {
        put: async (req: Request | string, res: Response) => {
          c.set(typeof req === 'string' ? req : new URL(req.url).pathname, res);
        },
        addAll: async () => {},
      };
    },
    match: async (req: Request | string) => {
      const key = typeof req === 'string' ? req : new URL(req.url).pathname;
      for (const c of store.values()) if (c.has(key)) return c.get(key)!.clone();
      return undefined;
    },
    keys: async () => [...store.keys()],
    delete: async (k: string) => store.delete(k),
  };
  const handlers: Record<string, Handler> = {};
  const self = {
    location: { origin: 'https://cordon.test' },
    addEventListener: (type: string, h: Handler) => (handlers[type] = h),
    skipWaiting: () => {},
    clients: { claim: async () => {} },
  };
  const code = template.replace('__VERSION__', 'v1').replace('__PRECACHE__', '[]');
  new Function('self', 'caches', 'fetch', code)(self, caches, async (req: Request) =>
    respond(req.url),
  );
  const navigate = async (path: string): Promise<Response> => {
    let out: Promise<Response> | undefined;
    const request = {
      url: `https://cordon.test${path}`,
      method: 'GET',
      mode: 'navigate',
    } as unknown as Request;
    handlers['fetch']!({ request, respondWith: (p) => (out = p), waitUntil: () => {} });
    const res = await out!;
    await new Promise((r) => setTimeout(r, 0));
    return res;
  };
  const cachedEntry = async () => (await caches.match('/'))?.text();
  return { navigate, cachedEntry };
};

describe('service worker navigation cache', () => {
  it('keeps the last good entry page when a navigation returns an error', async () => {
    let status = 200;
    const sw = loadWorker(
      () => new Response(status === 200 ? 'game' : 'upstream error', { status }),
    );
    await sw.navigate('/');
    expect(await sw.cachedEntry()).toBe('game');
    status = 503;
    const res = await sw.navigate('/');
    expect(res.status).toBe(503);
    expect(await sw.cachedEntry()).toBe('game');
  });

  it('does not store other pages opened directly as the entry page', async () => {
    const sw = loadWorker(
      (url) => new Response(new URL(url).pathname === '/' ? 'game' : 'not the game'),
    );
    await sw.navigate('/');
    await sw.navigate('/404');
    await sw.navigate('/sw.js');
    expect(await sw.cachedEntry()).toBe('game');
  });
});
