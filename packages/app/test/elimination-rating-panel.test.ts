// EliminationRatingPanel: the "How was the match?" panel a player sees when
// they are eliminated for good. It is most players' only chance to rate a
// match, so a silent break in mounting, dismissing or the grace window costs
// real feedback.
//
// No jsdom here: the panel only needs element creation, a class list, real
// EventTarget for the taps and a session store, which the shared fake DOM in
// helpers/fake-panel-dom.ts already provides. Node's mock timers pin the clock
// and the auto-hide timer, so the grace window is testable without sleeping.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ELIMINATION_RATING_GRACE_MS } from '../src/elimination-rating.ts';
import { EliminationRatingPanel } from '../src/ui/elimination-rating-panel.ts';
import { FakeElement, installFakeDom } from './helpers/fake-panel-dom.ts';

interface Posted {
  url: string;
  body: Record<string, unknown>;
}

interface Env {
  host: FakeElement;
  posts: Posted[];
  panel: EliminationRatingPanel;
  restore: () => void;
}

// The rating posts through the app's fire-and-forget fetch, which reads
// location and window when it is called, so those are stubbed here.
function installEnv(): Env {
  const dom = installFakeDom();
  const g = globalThis as Record<string, unknown>;
  const prev = { location: g.location, fetch: g.fetch };
  const posts: Posted[] = [];
  const session = new Map<string, string>();

  const win = g.window as Record<string, unknown>;
  win.sessionStorage = {
    getItem: (key: string) => session.get(key) ?? null,
    setItem: (key: string, value: string) => void session.set(key, value),
  };
  win.innerWidth = 1280;
  win.innerHeight = 720;
  g.location = { search: '', hostname: 'localhost' };
  g.fetch = (url: string, init: { body?: string }) => {
    posts.push({ url, body: JSON.parse(init.body ?? '{}') as Record<string, unknown> });
    return Promise.resolve({ ok: true });
  };

  const host = new FakeElement('div');
  return {
    host,
    posts,
    panel: new EliminationRatingPanel(host as unknown as HTMLElement, () => false),
    restore: () => {
      g.location = prev.location;
      g.fetch = prev.fetch;
      dom.restore();
    },
  };
}

const dialogs = (host: FakeElement): FakeElement[] =>
  host.children.filter((child) => child.classList.contains('elim-rating'));

const ratingButtons = (root: FakeElement): FakeElement[] => {
  const out: FakeElement[] = [];
  const stack = [...root.children];
  while (stack.length > 0) {
    const el = stack.shift()!;
    if (el.classList.contains('quick-rating-btn')) out.push(el);
    stack.push(...el.children);
  }
  return out;
};

test('show mounts one dismissible dialog for the rating', () => {
  const env = installEnv();
  try {
    env.panel.show('ffa', 3);
    const shown = dialogs(env.host);
    assert.equal(shown.length, 1);
    const root = shown[0]!;
    assert.equal((root as unknown as Record<string, string>)['aria-label'], 'How was the match?');
    assert.equal((root as unknown as Record<string, string>).role, 'dialog');
    assert.ok(root.textContent.includes('How was the match?'));
    assert.equal(ratingButtons(root).length, 3);

    // Shown again, it replaces the old panel rather than stacking a second one.
    env.panel.show('ffa', 5);
    assert.equal(dialogs(env.host).length, 1);
  } finally {
    env.restore();
  }
});

test('the close button and hide() both take the panel away', () => {
  const env = installEnv();
  try {
    env.panel.show('ffa', 1);
    const close = dialogs(env.host)[0]!.querySelector('.exit-intent-close');
    assert.ok(close, 'the panel has a close button');
    close.dispatchEvent(new Event('click'));
    assert.equal(dialogs(env.host).length, 0);

    env.panel.show('ffa', 1);
    assert.equal(dialogs(env.host).length, 1);
    env.panel.hide();
    assert.equal(dialogs(env.host).length, 0);
  } finally {
    env.restore();
  }
});

test('with autoHideMs it leaves on its own, unless the player touched it', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const env = installEnv();
  try {
    env.panel.show('ffa', 1, 'eliminated', 4000);
    t.mock.timers.tick(3999);
    assert.equal(dialogs(env.host).length, 1);
    t.mock.timers.tick(1);
    assert.equal(dialogs(env.host).length, 0, 'unanswered, it closes itself');

    // A tap on it means the player is using it: it stays.
    env.panel.show('ffa', 1, 'eliminated', 4000);
    const root = dialogs(env.host)[0]!;
    root.dispatchEvent(new Event('pointerdown'));
    t.mock.timers.tick(4000);
    assert.equal(dialogs(env.host).length, 1);
  } finally {
    env.restore();
  }
});

test('a tap inside the grace window posts nothing', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const env = installEnv();
  try {
    env.panel.show('ffa', 1);
    const root = dialogs(env.host)[0]!;
    const [first] = ratingButtons(root);
    assert.ok(first, 'the panel shows the rating buttons');

    // Leftover match input: the tap lands, and is dropped.
    first.dispatchEvent(new Event('click'));
    assert.equal(env.posts.length, 0);

    t.mock.timers.tick(ELIMINATION_RATING_GRACE_MS);
    const again = ratingButtons(dialogs(env.host)[0]!)[0]!;
    again.dispatchEvent(new Event('click'));
    assert.equal(env.posts.length, 1);
    assert.equal(env.posts[0]!.body.reason, 'fun');
    const context = env.posts[0]!.body.context as Record<string, unknown>;
    assert.equal(context.trigger, 'eliminated');
    assert.equal(context.mode, 'ffa');
    assert.equal(context.placement, 1);
  } finally {
    env.restore();
  }
});
