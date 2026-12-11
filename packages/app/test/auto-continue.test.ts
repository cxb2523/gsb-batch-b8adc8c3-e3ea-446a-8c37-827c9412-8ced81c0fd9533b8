import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { AutoContinue, CANCEL_GRACE_MS, KEEPS_COUNTDOWN_SELECTOR } from '../src/ui/auto-continue.ts';

// Only the DOM operations used by AutoContinue: ancestry checks and events.
// Dispatch on root with a child target to model a bubbled DOM interaction.
class FakeNode extends EventTarget {
  readonly parent: FakeNode | null;

  constructor(parent: FakeNode | null = null) {
    super();
    this.parent = parent;
  }

  contains(node: FakeNode): boolean {
    for (let current: FakeNode | null = node; current; current = current.parent) {
      if (current === this) return true;
    }
    return false;
  }
}

class FakeElement extends FakeNode {
  textContent = 'Play again';
  keepsCountdown = false;

  closest(selector: string): FakeElement | null {
    assert.equal(selector, '[data-keeps-countdown]');
    if (this.keepsCountdown) return this;
    for (let current = this.parent; current; current = current.parent) {
      if (current instanceof FakeElement && current.keepsCountdown) return current;
    }
    return null;
  }
}

function setup(t: TestContext, seconds?: number) {
  const descriptors = {
    Node: Object.getOwnPropertyDescriptor(globalThis, 'Node'),
    Element: Object.getOwnPropertyDescriptor(globalThis, 'Element'),
  };
  Object.defineProperty(globalThis, 'Node', { configurable: true, value: FakeNode });
  Object.defineProperty(globalThis, 'Element', { configurable: true, value: FakeElement });
  t.mock.timers.enable({ apis: ['Date', 'setInterval'], now: 0 });
  const root = new FakeElement();
  const button = new FakeElement(root);
  const countdown = new AutoContinue(root as unknown as HTMLElement, button as unknown as HTMLButtonElement, seconds);
  t.after(() => {
    countdown.cancel();
    for (const name of ['Node', 'Element'] as const) {
      const descriptor = descriptors[name];
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else Reflect.deleteProperty(globalThis, name);
    }
  });
  const interact = (type: 'pointerdown' | 'keydown', target: FakeNode = root): void => {
    const event = new Event(type);
    Object.defineProperty(event, 'target', { value: target });
    root.dispatchEvent(event);
  };
  return { root, button, countdown, interact };
}

test('default countdown updates the label and fires exactly once after six seconds', (t) => {
  const { countdown, button } = setup(t);
  let fires = 0;
  countdown.start(() => fires++);
  assert.equal(button.textContent, 'Play again (6)');
  for (let left = 5; left >= 1; left--) {
    t.mock.timers.tick(1000);
    assert.equal(button.textContent, `Play again (${left})`);
    assert.equal(fires, 0);
  }
  t.mock.timers.tick(999);
  assert.equal(fires, 0);
  t.mock.timers.tick(1);
  assert.equal(fires, 1);
  assert.equal(button.textContent, 'Play again');
  t.mock.timers.tick(10000);
  assert.equal(fires, 1);
});

test('explicit cancellation during grace restores the label and prevents the callback', (t) => {
  const { countdown, button } = setup(t);
  let fires = 0;
  countdown.start(() => fires++);
  t.mock.timers.tick(CANCEL_GRACE_MS - 1);
  countdown.cancel();
  countdown.cancel();
  assert.equal(button.textContent, 'Play again');
  t.mock.timers.tick(10000);
  assert.equal(fires, 0);
});

for (const type of ['pointerdown', 'keydown'] as const) {
  test(`${type} before grace expires is ignored and the countdown still fires`, (t) => {
    const { countdown, interact } = setup(t);
    let fires = 0;
    countdown.start(() => fires++);
    t.mock.timers.tick(CANCEL_GRACE_MS - 1);
    interact(type);
    t.mock.timers.tick(6000);
    assert.equal(fires, 1);
  });

  test(`${type} at the grace boundary cancels the countdown`, (t) => {
    const { countdown, button, interact } = setup(t);
    let fires = 0;
    countdown.start(() => fires++);
    t.mock.timers.tick(CANCEL_GRACE_MS);
    interact(type);
    assert.equal(button.textContent, 'Play again');
    t.mock.timers.tick(10000);
    assert.equal(fires, 0);
  });
}

test('interactions on the play button or its child do not cancel after grace', (t) => {
  const { countdown, button, interact } = setup(t);
  let fires = 0;
  countdown.start(() => fires++);
  t.mock.timers.tick(CANCEL_GRACE_MS);
  interact('pointerdown', button);
  interact('keydown', new FakeNode(button));
  t.mock.timers.tick(6000);
  assert.equal(fires, 1);
});

test('the keeps-countdown element and its descendants preserve the countdown', (t) => {
  assert.equal(KEEPS_COUNTDOWN_SELECTOR, '[data-keeps-countdown]');
  const { countdown, root, interact } = setup(t);
  const rating = new FakeElement(root);
  rating.keepsCountdown = true;
  const ratingChild = new FakeElement(rating);
  let fires = 0;
  countdown.start(() => fires++);
  t.mock.timers.tick(CANCEL_GRACE_MS);
  interact('pointerdown', rating);
  interact('keydown', ratingChild);
  t.mock.timers.tick(6000);
  assert.equal(fires, 1);
});

test('restart replaces the old callback, resets grace, and respects a custom countdown', (t) => {
  const { countdown, button, interact } = setup(t, 2.2);
  let oldFires = 0;
  let newFires = 0;
  countdown.start(() => oldFires++);
  assert.equal(button.textContent, 'Play again (3)');
  t.mock.timers.tick(2000);
  countdown.start(() => newFires++);
  interact('pointerdown');
  assert.equal(button.textContent, 'Play again (3)');
  t.mock.timers.tick(2999);
  assert.equal(oldFires, 0);
  assert.equal(newFires, 0);
  t.mock.timers.tick(1);
  assert.equal(newFires, 1);
  t.mock.timers.tick(10000);
  assert.equal(oldFires, 0);
  assert.equal(newFires, 1);
});
