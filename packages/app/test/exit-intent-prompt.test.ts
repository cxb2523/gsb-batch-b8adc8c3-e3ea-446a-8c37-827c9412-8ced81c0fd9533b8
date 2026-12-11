// The phone path of installExitIntentPrompt: "Welcome back. How was it?" when a
// player returns to the tab after stepping away from a live match.
//
// The desktop pointer rule (shouldShowExitIntent) is covered in exit-intent.test.ts;
// this covers the visibilitychange path, which needs a document to fire on and a
// clock to measure the away time, so both are faked here.
import { mock, test } from 'node:test';
import assert from 'node:assert/strict';
import { EXIT_INTENT_MIN_MATCH_AGE_SEC, EXIT_INTENT_SHOWN_KEY, type MatchStanding } from '../src/exit-intent.ts';
import { FakeElement, installFakeDom } from './helpers/fake-panel-dom.ts';

const TAB_RETURN_MIN_AWAY_MS = 4000;

class FakeDocument extends EventTarget {
  visibilityState: 'visible' | 'hidden' = 'visible';
  body = new FakeElement('body');
  createElement(tag: string): FakeElement {
    return new FakeElement(tag);
  }
}

interface Env {
  doc: FakeDocument;
  storage: Map<string, string>;
  prompts: () => FakeElement[];
  install: (over: { playingLive?: boolean, matchAgeSec?: number, matchIndex?: number, standing?: MatchStanding }) => void;
  hide: () => void;
  show: () => void;
  restore: () => void;
}

// localStorage is read through the bare global, so it is stubbed per case: a Map
// for the normal path, a throwing object for the storage-denied one.
function installEnv(options: { storageThrows?: boolean } = {}): Env {
  const dom = installFakeDom();
  const g = globalThis as Record<string, unknown>;
  const prev = { document: g.document, localStorage: g.localStorage };
  const doc = new FakeDocument();
  const storage = new Map<string, string>();
  g.document = doc;
  g.localStorage = options.storageThrows
    ? {
        getItem: () => {
          throw new Error('denied');
        },
        setItem: () => {
          throw new Error('denied');
        },
      }
    : {
        getItem: (key: string) => storage.get(key) ?? null,
        setItem: (key: string, value: string) => void storage.set(key, value),
      };

  return {
    doc,
    storage,
    prompts: () => doc.body.children.filter(child => child.id === 'exit-intent'),
    install: over => {
      installExitIntentPrompt({
        playingLive: () => over.playingLive ?? true,
        matchAgeSec: () => over.matchAgeSec ?? EXIT_INTENT_MIN_MATCH_AGE_SEC,
        matchIndex: () => over.matchIndex ?? 1,
        isTouchActive: () => true,
        standing: () => over.standing ?? null,
      });
    },
    hide: () => {
      doc.visibilityState = 'hidden';
      doc.dispatchEvent(new Event('visibilitychange'));
    },
    show: () => {
      doc.visibilityState = 'visible';
      doc.dispatchEvent(new Event('visibilitychange'));
    },
    restore: () => {
      g.document = prev.document;
      g.localStorage = prev.localStorage;
      dom.restore();
    },
  };
}

let installExitIntentPrompt: typeof import('../src/ui/exit-intent-prompt.ts')['installExitIntentPrompt'];

test.before(async () => {
  ({ installExitIntentPrompt } = await import('../src/ui/exit-intent-prompt.ts'));
});

test('a live player who steps away for 4 s and comes back gets the prompt once', () => {
  const env = installEnv();
  const clock = mock.timers;
  clock.enable({ apis: ['Date'] });
  try {
    env.install({});
    env.hide();
    clock.tick(TAB_RETURN_MIN_AWAY_MS);

    env.show();

    const prompts = env.prompts();
    assert.equal(prompts.length, 1);
    assert.equal(prompts[0]?.children[0]?.textContent.includes('Welcome back. How was it?'), true);
    assert.equal(env.storage.get(EXIT_INTENT_SHOWN_KEY), '1');
  } finally {
    clock.reset();
    env.restore();
  }
});

test('a short trip back, or a match that was not live, mounts nothing', () => {
  const clock = mock.timers;
  clock.enable({ apis: ['Date'] });
  const shortTrip = installEnv();
  try {
    shortTrip.install({});
    shortTrip.hide();
    clock.tick(TAB_RETURN_MIN_AWAY_MS - 1);
    shortTrip.show();
    assert.equal(shortTrip.prompts().length, 0);
  } finally {
    shortTrip.restore();
  }

  const notLive = installEnv();
  try {
    notLive.install({ playingLive: false });
    notLive.hide();
    clock.tick(TAB_RETURN_MIN_AWAY_MS * 2);
    notLive.show();
    assert.equal(notLive.prompts().length, 0);
  } finally {
    notLive.restore();
    clock.reset();
  }
});

test('a second away-and-back never mounts it again, and a stored key silences a new install', () => {
  const clock = mock.timers;
  clock.enable({ apis: ['Date'] });
  const env = installEnv();
  try {
    env.install({});
    env.hide();
    clock.tick(TAB_RETURN_MIN_AWAY_MS);
    env.show();
    assert.equal(env.prompts().length, 1);

    env.hide();
    clock.tick(TAB_RETURN_MIN_AWAY_MS * 2);
    env.show();
    assert.equal(env.prompts().length, 1);

    // A fresh page load with the key already stored stays quiet too.
    const again = installEnv();
    try {
      again.storage.set(EXIT_INTENT_SHOWN_KEY, '1');
      again.install({});
      again.hide();
      clock.tick(TAB_RETURN_MIN_AWAY_MS);
      again.show();
      assert.equal(again.prompts().length, 0);
    } finally {
      again.restore();
    }
  } finally {
    clock.reset();
    env.restore();
  }
});

// The issue asks for "still mounts at most once per page" here. The code does something stricter:
// wasShown() fails closed when localStorage throws, so the prompt never mounts at all. This test
// pins the behaviour that is actually there; the PR asks which of the two is wanted.
test('with storage denied it never mounts, because the shown check fails closed', () => {
  const clock = mock.timers;
  clock.enable({ apis: ['Date'] });
  const env = installEnv({ storageThrows: true });
  try {
    env.install({});
    env.hide();
    clock.tick(TAB_RETURN_MIN_AWAY_MS);
    env.show();
    assert.equal(env.prompts().length, 0);

    env.hide();
    clock.tick(TAB_RETURN_MIN_AWAY_MS);
    env.show();
    assert.equal(env.prompts().length, 0);
  } finally {
    clock.reset();
    env.restore();
  }
});

test('in a first match the prompt leads with time left and rank; later matches keep the plain title', () => {
  const clock = mock.timers;
  clock.enable({ apis: ['Date'] });
  const standing = { clockText: '0:23', rank: 3, total: 8 };
  const first = installEnv();
  try {
    first.install({ standing });
    first.hide();
    clock.tick(TAB_RETURN_MIN_AWAY_MS);
    first.show();
    assert.equal(first.prompts()[0]?.children[0]?.textContent.includes("0:23 left. You're 3rd of 8."), true);
  } finally {
    first.restore();
  }
  const later = installEnv();
  try {
    later.install({ standing, matchIndex: 2 });
    later.hide();
    clock.tick(TAB_RETURN_MIN_AWAY_MS);
    later.show();
    assert.equal(later.prompts()[0]?.children[0]?.textContent.includes('Welcome back. How was it?'), true);
  } finally {
    later.restore();
    clock.reset();
  }
});
