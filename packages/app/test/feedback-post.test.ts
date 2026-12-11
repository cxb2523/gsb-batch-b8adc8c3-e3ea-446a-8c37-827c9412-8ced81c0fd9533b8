// postLeaveReason (src/feedback-post.ts) is how the in-game leave prompt and
// quick ratings reach /api/feedback. There is no DOM here, so each test stubs
// fetch, location and window on globalThis and restores them afterwards.
import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { postLeaveReason } from '../src/feedback-post.ts';

interface CapturedPost {
  url: string;
  init: RequestInit;
  body: Record<string, unknown>;
}

const realFetch = globalThis.fetch;
const hadWindow = 'window' in globalThis;
const realWindow = (globalThis as { window?: unknown }).window;
const hadLocation = 'location' in globalThis;
const realLocation = (globalThis as { location?: unknown }).location;

afterEach(() => {
  globalThis.fetch = realFetch;
  if (hadWindow) Object.assign(globalThis, { window: realWindow });
  else Reflect.deleteProperty(globalThis, 'window');
  if (hadLocation) Object.assign(globalThis, { location: realLocation });
  else Reflect.deleteProperty(globalThis, 'location');
});

function stub(opts: { search?: string; buildSha?: string; fetch?: () => Promise<unknown> } = {}): CapturedPost[] {
  const posts: CapturedPost[] = [];
  Object.assign(globalThis, {
    window: { innerWidth: 390, innerHeight: 844, ...(opts.buildSha !== undefined ? { __BASH_BUILD_SHA__: opts.buildSha } : {}) },
    location: { search: opts.search ?? '' },
    fetch: (url: string, init: RequestInit) => {
      posts.push({ url, init, body: JSON.parse(init.body as string) as Record<string, unknown> });
      return opts.fetch ? opts.fetch() : Promise.resolve(new Response(null, { status: 204 }));
    },
  });
  return posts;
}

function onlyPost(posts: CapturedPost[]): CapturedPost {
  assert.equal(posts.length, 1);
  return posts[0] as CapturedPost;
}

function contextOf(post: CapturedPost): Record<string, unknown> {
  return post.body.context as Record<string, unknown>;
}

test('posts a leave-reason JSON body to /api/feedback with keepalive', () => {
  const posts = stub();
  postLeaveReason('boring', '', false);
  const post = onlyPost(posts);
  assert.equal(post.url, '/api/feedback');
  assert.equal(post.init.method, 'POST');
  assert.equal(post.init.keepalive, true);
  assert.deepEqual(post.init.headers, { 'content-type': 'application/json' });
  assert.equal(post.body.kind, 'leave-reason');
  assert.equal(post.body.reason, 'boring');
});

test('qa: true is sent only when the URL has ?qa=1', () => {
  const withQa = stub({ search: '?qa=1' });
  postLeaveReason('bug', '', false);
  assert.equal(onlyPost(withQa).body.qa, true);

  const plain = stub({ search: '' });
  postLeaveReason('bug', '', false);
  assert.equal('qa' in onlyPost(plain).body, false);

  const otherValue = stub({ search: '?qa=0&x=1' });
  postLeaveReason('bug', '', false);
  assert.equal('qa' in onlyPost(otherValue).body, false);
});

test('an empty comment is left out of the body, a non-empty one is included', () => {
  const empty = stub();
  postLeaveReason('other', '', false);
  assert.equal('comment' in onlyPost(empty).body, false);

  const written = stub();
  postLeaveReason('other', 'camera too far out', false);
  assert.equal(onlyPost(written).body.comment, 'camera too far out');
});

test('context carries touchControls, the viewport and extra fields, with no buildSha when the window has none', () => {
  const posts = stub();
  postLeaveReason('too-hard', '', true, { trigger: 'exit-intent', matchAgeSec: 42, matchIndex: 3, mode: 'timed-brawl', placement: 7 });
  const context = contextOf(onlyPost(posts));
  assert.equal(context.touchControls, true);
  assert.deepEqual(context.viewport, { width: 390, height: 844 });
  assert.equal(context.trigger, 'exit-intent');
  assert.equal(context.matchAgeSec, 42);
  assert.equal(context.matchIndex, 3);
  assert.equal(context.mode, 'timed-brawl');
  assert.equal(context.placement, 7);
  assert.equal('buildSha' in context, false);
});

test('context carries buildSha when the window has one', () => {
  const posts = stub({ buildSha: 'abc1234' });
  postLeaveReason('laggy', '', false);
  const context = contextOf(onlyPost(posts));
  assert.equal(context.buildSha, 'abc1234');
  assert.equal(context.touchControls, false);
});

test('a rejecting fetch neither throws nor leaves an unhandled rejection', async () => {
  const unhandled: unknown[] = [];
  const onUnhandled = (reason: unknown) => void unhandled.push(reason);
  process.on('unhandledRejection', onUnhandled);
  try {
    const posts = stub({ fetch: () => Promise.reject(new TypeError('Failed to fetch')) });
    assert.doesNotThrow(() => postLeaveReason('confusing', 'offline', false));
    assert.equal(posts.length, 1);
    // Let the rejection settle so an unhandled one would be reported.
    await new Promise((resolve) => setImmediate(resolve));
  } finally {
    process.off('unhandledRejection', onUnhandled);
  }
  assert.deepEqual(unhandled, []);
});
