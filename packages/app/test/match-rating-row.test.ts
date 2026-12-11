// MatchRatingRow: the one-tap rating on the end screens. These ratings are the
// read on whether the match was fun, so a silent break costs real feedback.
//
// No jsdom here: the row only needs element creation, a class list, real
// EventTarget for the taps, and a session store, which the shared fake DOM in
// helpers/fake-panel-dom.ts already provides. The clock is pinned so the grace
// window is testable without sleeping.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RATING_GRACE_MS } from '../src/match-rating.ts';
import { FakeElement, installFakeDom } from './helpers/fake-panel-dom.ts';
import { QUICK_RATED_KEY } from '../src/quick-rating.ts';

interface Posted {
  url: string;
  body: Record<string, unknown>;
}

interface Env {
  slot: FakeElement;
  posts: Posted[];
  session: Map<string, string>;
  advance: (ms: number) => void;
  restore: () => void;
}

// The row posts through the app's fire-and-forget fetch, which reads
// location/window at call time, so those are stubbed before it is imported.
function installEnv(): Env {
  const dom = installFakeDom();
  const g = globalThis as Record<string, unknown>;
  const prev = { location: g.location, fetch: g.fetch, now: Date.now };
  const posts: Posted[] = [];
  const session = new Map<string, string>();
  let now = 1_000_000;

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
  Date.now = () => now;

  return {
    slot: new FakeElement('div'),
    posts,
    session,
    advance: (ms: number) => {
      now += ms;
    },
    restore: () => {
      Date.now = prev.now;
      g.location = prev.location;
      g.fetch = prev.fetch;
      dom.restore();
    },
  };
}

function buttons(slot: FakeElement): FakeElement[] {
  const row = slot.children[0];
  if (row === undefined) return [];
  return row.children.filter(child => child.className.includes('quick-rating-btn'));
}

function labels(slot: FakeElement): string[] {
  return buttons(slot).map(button => button.textContent);
}

function tap(button: FakeElement): void {
  button.dispatchEvent(new Event('click'));
}

test('renders the three choices, marked so a tap cannot cancel the countdown', async () => {
  const env = installEnv();
  try {
    const { MatchRatingRow } = await import('../src/ui/match-rating-row.ts');
    new MatchRatingRow(env.slot as unknown as HTMLElement).open('classic');

    assert.deepEqual(labels(env.slot), ['Fun', 'Meh', 'Confusing']);
    const row = env.slot.children[0] as FakeElement;
    assert.equal(row.dataset.keepsCountdown, '');
    // The buttons stay out of the tab order, so the end screen keeps focus.
    assert.equal(buttons(env.slot).every(button => button.tabIndex === -1), true);
  } finally {
    env.restore();
  }
});

test('a tap inside the grace window posts nothing: it is leftover match input', async () => {
  const env = installEnv();
  try {
    const { MatchRatingRow } = await import('../src/ui/match-rating-row.ts');
    new MatchRatingRow(env.slot as unknown as HTMLElement).open('classic');

    env.advance(RATING_GRACE_MS - 1);
    tap(buttons(env.slot)[0] as FakeElement);
    assert.equal(env.posts.length, 0);

    env.advance(1);
    tap(buttons(env.slot)[0] as FakeElement);
    assert.equal(env.posts.length, 1);
  } finally {
    env.restore();
  }
});

test('one tap after the grace window posts exactly one rating with the end-screen trigger', async () => {
  const env = installEnv();
  try {
    const { MatchRatingRow } = await import('../src/ui/match-rating-row.ts');
    new MatchRatingRow(env.slot as unknown as HTMLElement).open('classic');

    env.advance(RATING_GRACE_MS);
    tap(buttons(env.slot)[0] as FakeElement);

    assert.equal(env.posts.length, 1);
    const post = env.posts[0] as Posted;
    assert.equal(post.url, '/api/feedback');
    assert.equal(post.body.kind, 'leave-reason');
    assert.equal(post.body.reason, 'fun');
    assert.equal(post.body.comment, undefined);
    assert.deepEqual(
      (post.body.context as Record<string, unknown>).trigger,
      'end-screen-classic',
    );
  } finally {
    env.restore();
  }
});

test('a second tap after a choice does not post again', async () => {
  const env = installEnv();
  try {
    const { MatchRatingRow } = await import('../src/ui/match-rating-row.ts');
    new MatchRatingRow(env.slot as unknown as HTMLElement).open('classic');

    env.advance(RATING_GRACE_MS);
    tap(buttons(env.slot)[0] as FakeElement);
    assert.equal(env.posts.length, 1);

    // The choices are gone, so a stray second tap has nothing to land on.
    assert.deepEqual(labels(env.slot), []);
    const leftover = env.slot.children[0]?.children[0] as FakeElement | undefined;
    if (leftover !== undefined) tap(leftover);
    assert.equal(env.posts.length, 1);
  } finally {
    env.restore();
  }
});

test('an already-rated session is not asked again when the next end screen opens', async () => {
  const env = installEnv();
  try {
    const { MatchRatingRow } = await import('../src/ui/match-rating-row.ts');
    const row = new MatchRatingRow(env.slot as unknown as HTMLElement);

    row.open('classic');
    env.advance(RATING_GRACE_MS);
    tap(buttons(env.slot)[0] as FakeElement);
    assert.equal(env.session.get(QUICK_RATED_KEY), '1');

    // Same session, next match: the row is cleared and left empty.
    row.open('classic');
    assert.deepEqual(labels(env.slot), []);
    assert.equal(env.posts.length, 1);
  } finally {
    env.restore();
  }
});

test('a new session is offered the choices again, and the row clears what was there before', async () => {
  const env = installEnv();
  try {
    const { MatchRatingRow } = await import('../src/ui/match-rating-row.ts');
    const row = new MatchRatingRow(env.slot as unknown as HTMLElement);

    env.slot.appendChild(new FakeElement('div')).textContent = 'stale end screen';
    row.open('classic');
    assert.equal(labels(env.slot).length, 3);

    env.session.delete(QUICK_RATED_KEY);
    row.open('team');
    assert.deepEqual(labels(env.slot), ['Fun', 'Meh', 'Confusing']);
    assert.equal(env.slot.textContent.includes('stale end screen'), false);
  } finally {
    env.restore();
  }
});
