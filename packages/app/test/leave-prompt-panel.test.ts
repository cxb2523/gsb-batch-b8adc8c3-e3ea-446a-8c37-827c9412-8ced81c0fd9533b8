// Leave-reason prompt panel: mounted under the Play button on a player's next
// visit after leaving mid-match. No jsdom here: uses the shared fake DOM in
// helpers/fake-panel-dom.ts and stubs fetch + localStorage.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  LEAVE_PROMPT_SHOWN_KEY,
  LEAVE_REASONS,
  LEFT_MID_MATCH_KEY,
} from '../src/leave-prompt.ts';
import { mountLeavePrompt } from '../src/ui/leave-prompt-panel.ts';
import { FakeElement, installFakeDom } from './helpers/fake-panel-dom.ts';

interface Posted {
  url: string;
  body: Record<string, unknown>;
}

interface Env {
  container: FakeElement;
  anchor: FakeElement;
  trailing: FakeElement;
  posts: Posted[];
  storage: Map<string, string>;
  restore: () => void;
}

function installEnv(): Env {
  const dom = installFakeDom();
  const g = globalThis as Record<string, unknown>;
  const prev = { location: g.location, fetch: g.fetch };
  const posts: Posted[] = [];
  const storage = new Map<string, string>([[LEFT_MID_MATCH_KEY, '1']]);

  const win = g.window as Record<string, unknown>;
  win.localStorage = {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => void storage.set(key, value),
    removeItem: (key: string) => void storage.delete(key),
  };
  win.innerWidth = 1280;
  win.innerHeight = 720;
  g.location = { search: '', hostname: 'localhost' };
  g.fetch = (url: string, init: { body?: string }) => {
    posts.push({ url, body: JSON.parse(init.body ?? '{}') as Record<string, unknown> });
    return Promise.resolve({ ok: true });
  };

  const container = new FakeElement('div');
  const anchor = new FakeElement('button');
  const trailing = new FakeElement('span');
  container.append(anchor, trailing);

  return {
    container,
    anchor,
    trailing,
    posts,
    storage,
    restore: () => {
      g.location = prev.location;
      g.fetch = prev.fetch;
      dom.restore();
    },
  };
}

test('mounting inserts #leave-prompt after the given element with one chip per reason and Send disabled', () => {
  const env = installEnv();
  try {
    mountLeavePrompt(env.anchor as unknown as HTMLElement, () => false);

    assert.equal(env.container.children.length, 3);
    assert.equal(env.container.children[0], env.anchor);
    const root = env.container.children[1]!;
    assert.equal(root.id, 'leave-prompt');
    assert.equal(env.container.children[2], env.trailing);

    const chips = root.querySelector('.leave-prompt-chips');
    assert.ok(chips);
    assert.equal(chips.children.length, LEAVE_REASONS.length);
    for (let i = 0; i < LEAVE_REASONS.length; i++) {
      const chip: FakeElement = chips.children[i]!;
      assert.equal(chip.dataset.reason, LEAVE_REASONS[i]!.id);
      assert.equal(chip.textContent, LEAVE_REASONS[i]!.label);
      assert.equal(chip.getAttribute('aria-pressed'), 'false');
    }

    const send = root.querySelector('.leave-prompt-send');
    assert.ok(send);
    assert.equal(send.disabled, true);
  } finally {
    env.restore();
  }
});

test('clicking a chip sets aria-pressed="true" on that chip only and enables Send', () => {
  const env = installEnv();
  try {
    mountLeavePrompt(env.anchor as unknown as HTMLElement, () => false);
    const root = env.container.children[1]!;
    const chips = root.querySelector('.leave-prompt-chips')!.children;
    const send = root.querySelector('.leave-prompt-send')!;

    chips[1]!.dispatchEvent(new Event('click'));
    assert.equal(send.disabled, false);
    for (let i = 0; i < chips.length; i++) {
      assert.equal(chips[i]!.getAttribute('aria-pressed'), i === 1 ? 'true' : 'false');
    }

    chips[4]!.dispatchEvent(new Event('click'));
    for (let i = 0; i < chips.length; i++) {
      assert.equal(chips[i]!.getAttribute('aria-pressed'), i === 4 ? 'true' : 'false');
    }
  } finally {
    env.restore();
  }
});

test('Send posts the selected reason with trimmed comment, caps free-text at 200 chars, and removes after thanks', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const env = installEnv();
  try {
    mountLeavePrompt(env.anchor as unknown as HTMLElement, () => true);
    const root = env.container.children[1]!;
    const chips = root.querySelector('.leave-prompt-chips')!.children;
    const input = root.querySelector('.leave-prompt-input')!;
    const send = root.querySelector('.leave-prompt-send')!;

    assert.equal(input.maxLength, 200);

    // Clicking Send before selecting a chip does not post.
    send.dispatchEvent(new Event('click'));
    assert.equal(env.posts.length, 0);

    const laggyIdx = LEAVE_REASONS.findIndex((r) => r.id === 'laggy');
    chips[laggyIdx]!.dispatchEvent(new Event('click'));
    input.value = '  frame drops on arena  ';
    send.dispatchEvent(new Event('click'));

    assert.equal(env.posts.length, 1);
    assert.equal(env.posts[0]!.url, '/api/feedback');
    assert.equal(env.posts[0]!.body.kind, 'leave-reason');
    assert.equal(env.posts[0]!.body.reason, 'laggy');
    assert.equal(env.posts[0]!.body.comment, 'frame drops on arena');
    const ctx = env.posts[0]!.body.context as Record<string, unknown>;
    assert.equal(ctx.touchControls, true);
    assert.equal(ctx.trigger, 'next-visit');

    assert.equal(env.storage.get(LEAVE_PROMPT_SHOWN_KEY), '1');
    assert.equal(env.storage.has(LEFT_MID_MATCH_KEY), false);
    assert.equal(root.textContent, 'Thanks');
    assert.equal(root.className, 'leave-prompt leave-prompt-thanks');

    t.mock.timers.tick(1999);
    assert.equal(env.container.children.includes(root), true);
    t.mock.timers.tick(1);
    assert.equal(env.container.children.includes(root), false);
  } finally {
    env.restore();
  }
});

test('the close button dismisses the panel without posting', () => {
  const env = installEnv();
  try {
    mountLeavePrompt(env.anchor as unknown as HTMLElement, () => false);
    const root = env.container.children[1]!;
    const close = root.querySelector('.leave-prompt-close');
    assert.ok(close);

    close.dispatchEvent(new Event('click'));

    assert.equal(env.posts.length, 0);
    assert.equal(env.container.children.includes(root), false);
    assert.equal(env.storage.get(LEAVE_PROMPT_SHOWN_KEY), '1');
    assert.equal(env.storage.has(LEFT_MID_MATCH_KEY), false);
  } finally {
    env.restore();
  }
});
