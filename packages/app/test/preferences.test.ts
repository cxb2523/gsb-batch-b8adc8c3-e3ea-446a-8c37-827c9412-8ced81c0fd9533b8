// Direct coverage for PlayerPreferences (issue #147): the reduced-motion
// default and persistence, and per-slot key-binding remapping. The class
// consults `window.matchMedia` for the OS-level preference and bare
// `localStorage` for both persisted settings, so the tests stub both on
// globalThis (same window-stub pattern as matches-played.test.ts).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PlayerPreferences } from '../src/flow/preferences.ts';
import {
  DEFAULT_P1_BINDING,
  DEFAULT_P2_BINDING,
  type KeyBinding,
} from '@bash-fighter/input';

const REDUCED_MOTION_KEY = 'bash-fighter-reduced-motion';
const BINDINGS_KEY = 'bash-fighter:key-bindings';

interface FakeStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

function memoryStorage(initial: Record<string, string> = {}): FakeStorage & { data: Map<string, string> } {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => {
      data.set(key, value);
    },
  };
}

/** A storage whose getter-level denial is simulated by throwing on every
 *  call, matching a browser that blocks storage outright. */
function throwingStorage(): FakeStorage {
  return {
    getItem: () => {
      throw new Error('storage denied');
    },
    setItem: () => {
      throw new Error('storage denied');
    },
  };
}

/** Runs `fn` with `localStorage` and `window.matchMedia` stubbed on
 *  globalThis, then restores whatever was there before. */
function withBrowser(
  storage: FakeStorage,
  matches: boolean,
  fn: (calls: { mediaQueries: string[] }) => void,
): void {
  const g = globalThis as Record<string, unknown>;
  const hadLS = 'localStorage' in g;
  const prevLS = g.localStorage;
  const hadW = 'window' in g;
  const prevW = g.window;
  const mediaQueries: string[] = [];
  g.localStorage = storage;
  g.window = {
    matchMedia: (query: string) => {
      mediaQueries.push(query);
      return { matches };
    },
  };
  try {
    fn({ mediaQueries });
  } finally {
    if (hadLS) g.localStorage = prevLS;
    else delete g.localStorage;
    if (hadW) g.window = prevW;
    else delete g.window;
  }
}

test('first visit with nothing stored follows the OS prefers-reduced-motion query', () => {
  withBrowser(memoryStorage(), true, ({ mediaQueries }) => {
    const prefs = new PlayerPreferences();
    assert.equal(prefs.reducedMotion, true);
    assert.deepEqual(mediaQueries, ['(prefers-reduced-motion: reduce)']);
  });
  withBrowser(memoryStorage(), false, ({ mediaQueries }) => {
    const prefs = new PlayerPreferences();
    assert.equal(prefs.reducedMotion, false);
    assert.deepEqual(mediaQueries, ['(prefers-reduced-motion: reduce)']);
  });
});

test('a stored true/false wins over the OS setting without consulting it', () => {
  withBrowser(memoryStorage({ [REDUCED_MOTION_KEY]: 'true' }), false, ({ mediaQueries }) => {
    const prefs = new PlayerPreferences();
    assert.equal(prefs.reducedMotion, true);
    assert.deepEqual(mediaQueries, []);
  });
  withBrowser(memoryStorage({ [REDUCED_MOTION_KEY]: 'false' }), true, ({ mediaQueries }) => {
    const prefs = new PlayerPreferences();
    assert.equal(prefs.reducedMotion, false);
    assert.deepEqual(mediaQueries, []);
  });
});

test('setReducedMotion persists the new value under the right key', () => {
  const storage = memoryStorage();
  withBrowser(storage, false, () => {
    const prefs = new PlayerPreferences();
    prefs.setReducedMotion(true);
    assert.equal(prefs.reducedMotion, true);
    assert.equal(storage.getItem(REDUCED_MOTION_KEY), 'true');
  });
});

test('blocked storage falls back to the OS query instead of failing the boot', () => {
  withBrowser(throwingStorage(), true, ({ mediaQueries }) => {
    const prefs = new PlayerPreferences();
    assert.equal(prefs.reducedMotion, true);
    assert.deepEqual(mediaQueries, ['(prefers-reduced-motion: reduce)']);
  });
});

test('blocked storage keeps an in-memory reduced-motion choice', () => {
  withBrowser(throwingStorage(), false, () => {
    const prefs = new PlayerPreferences();
    assert.equal(prefs.reducedMotion, false);
    // Must not throw, and the in-memory value still flips.
    prefs.setReducedMotion(true);
    assert.equal(prefs.reducedMotion, true);
    prefs.setReducedMotion(false);
    assert.equal(prefs.reducedMotion, false);
  });
});

test('setBinding updates the right slot and persists both bindings', () => {
  const storage = memoryStorage();
  withBrowser(storage, false, () => {
    const prefs = new PlayerPreferences();
    const customP1: KeyBinding = { ...DEFAULT_P1_BINDING, attack: 'KeyZ' };
    prefs.setBinding(0, customP1);
    assert.equal(prefs.bindings.p1.attack, 'KeyZ');
    assert.deepEqual(prefs.bindings.p2, DEFAULT_P2_BINDING);
    const saved = JSON.parse(storage.getItem(BINDINGS_KEY) as string);
    assert.deepEqual(saved.p1, customP1);
    assert.deepEqual(saved.p2, DEFAULT_P2_BINDING);

    const customP2: KeyBinding = { ...DEFAULT_P2_BINDING, jump: 'Numpad0' };
    prefs.setBinding(1, customP2);
    assert.equal(prefs.bindings.p2.jump, 'Numpad0');
    assert.equal(prefs.bindings.p1.attack, 'KeyZ');
    const saved2 = JSON.parse(storage.getItem(BINDINGS_KEY) as string);
    assert.deepEqual(saved2.p1, customP1);
    assert.deepEqual(saved2.p2, customP2);
  });
});

test('saved bindings are loaded instead of the defaults', () => {
  const customP1: KeyBinding = { ...DEFAULT_P1_BINDING, jump: 'Enter' };
  const storage = memoryStorage({
    [BINDINGS_KEY]: JSON.stringify({ p1: customP1, p2: DEFAULT_P2_BINDING }),
  });
  withBrowser(storage, false, () => {
    const prefs = new PlayerPreferences();
    assert.deepEqual(prefs.bindings.p1, customP1);
    assert.deepEqual(prefs.bindings.p2, DEFAULT_P2_BINDING);
  });
});
