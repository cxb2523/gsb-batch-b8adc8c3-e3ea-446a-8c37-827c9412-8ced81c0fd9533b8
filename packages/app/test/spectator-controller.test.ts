import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SpectatorController, type SpectatorFrameInput } from '../src/spectator/controller.ts';
import type { MatchAdapter } from '../src/spectator/types.ts';

const frame: SpectatorFrameInput = {
  positions: [{ x: -40, y: 0 }, { x: 10, y: 20 }, { x: 80, y: 30 }, { x: 120, y: 40 }],
  viewWidth: 1280,
  viewHeight: 720,
  arena: { minX: -300, maxX: 300, minY: -100, maxY: 200 },
  dtSeconds: 1 / 60,
};

function setup(initialSurvivors = [0, 1, 2, 3]) {
  let survivors = initialSurvivors;
  const adapter: MatchAdapter = {
    fighterCount: 4,
    update() {},
    status: (index) => ({ eliminated: !survivors.includes(index), eliminationTick: null, placement: null, koCount: 0 }),
    survivorIndices: () => [...survivors],
    liveArenaBounds: () => frame.arena,
    isMatchOver: () => survivors.length <= 1,
  };
  const controller = new SpectatorController(adapter, 0, { centerX: 0, centerY: 0, scale: 2 });
  return { controller, setSurvivors: (next: number[]) => { survivors = next; } };
}

test('activation starts following a survivor other than the local fighter', () => {
  const { controller } = setup();
  assert.equal(controller.isActive, false);
  assert.equal(controller.followedIndex, null);
  controller.activate();
  assert.equal(controller.isActive, true);
  assert.equal(controller.currentMode, 'follow');
  assert.equal(controller.followedIndex, 1);
  controller.cycleNext();
  controller.activate();
  assert.equal(controller.followedIndex, 2, 'repeated activation must not reset the target');
});

test('cycling visits only survivors, excludes the local fighter, and wraps', () => {
  const { controller } = setup([0, 1, 3]);
  controller.activate();
  controller.cycleNext();
  assert.equal(controller.followedIndex, 3);
  controller.cycleNext();
  assert.equal(controller.followedIndex, 1);
  controller.cycleNext();
  assert.equal(controller.followedIndex, 3);
});

test('overview toggles both ways and cycling returns to follow mode', () => {
  const { controller } = setup();
  controller.activate();
  controller.toggleOverview();
  assert.equal(controller.currentMode, 'overview');
  controller.toggleOverview();
  assert.equal(controller.currentMode, 'follow');
  assert.equal(controller.followedIndex, 1);
  controller.toggleOverview();
  controller.cycleNext();
  assert.equal(controller.currentMode, 'follow');
  assert.equal(controller.followedIndex, 2);
});

test('deactivation clears the target and reactivation selects a current survivor', () => {
  const { controller, setSurvivors } = setup();
  controller.activate();
  controller.deactivate();
  assert.equal(controller.isActive, false);
  assert.equal(controller.followedIndex, null);
  setSurvivors([3]);
  controller.activate();
  assert.equal(controller.isActive, true);
  assert.equal(controller.followedIndex, 3);
});

test('update returns finite camera coordinates in follow and overview modes', () => {
  const { controller } = setup();
  controller.activate();
  for (const mode of ['follow', 'overview']) {
    assert.equal(controller.currentMode, mode);
    const view = controller.update(frame);
    assert.ok(Object.values(view).every(Number.isFinite));
    assert.ok(view.scale > 0);
    controller.toggleOverview();
  }
});

test('an eliminated follow target is replaced by another survivor on update', () => {
  const { controller, setSurvivors } = setup();
  controller.activate();
  assert.equal(controller.followedIndex, 1);
  setSurvivors([0, 3]);
  controller.update(frame);
  assert.equal(controller.followedIndex, 3);
});

test('no other survivors leaves no follow target and a finite overview fallback', () => {
  const { controller, setSurvivors } = setup([0]);
  controller.activate();
  assert.equal(controller.followedIndex, null);
  controller.cycleNext();
  assert.equal(controller.followedIndex, null);
  setSurvivors([]);
  const view = controller.update({ ...frame, positions: [] });
  assert.ok(Object.values(view).every(Number.isFinite));
  assert.ok(view.scale > 0);
});

// Smoothing is cross-frame memory: switching the watched subject must cut
// straight to the new one, not glide across the arena from the old one.
function farFrame(): SpectatorFrameInput {
  return {
    positions: [
      { x: 0, y: 0 },
      { x: -900, y: 0 },
      { x: 900, y: 0 },
      { x: 900, y: 400 },
    ],
    viewWidth: 1280,
    viewHeight: 720,
    arena: { minX: -1000, maxX: 1000, minY: -300, maxY: 600 },
    dtSeconds: 1 / 60,
  };
}

test('the first frame after activation snaps to the subject instead of sliding from the placeholder view', () => {
  const { controller } = setup();
  controller.activate();
  const view = controller.update(farFrame());
  // A follow camera centers exactly on the followed fighter; a glide from
  // the constructor's {centerX:0} view would land well short of x=-900.
  assert.equal(view.centerX, -900);
});

test('cycling to another survivor snaps the camera onto the new subject', () => {
  const { controller } = setup();
  controller.activate();
  controller.update(farFrame()); // settles onto survivor 1 at x=-900
  controller.cycleNext(); // -> survivor 2 at x=900
  const view = controller.update(farFrame());
  assert.equal(view.centerX, 900, 'switching subjects must cut, not glide from the old subject');
});

test('toggling overview snaps rather than sweeping in from the followed fighter', () => {
  const { controller } = setup();
  controller.activate();
  const f = farFrame();
  const followView = controller.update(f); // follow view centered on survivor 1
  controller.toggleOverview(); // -> overview
  const snapped = controller.update(f);
  // The snap must land on the overview framing (a wide, far-zoomed-out view
  // of all survivors), not remain up close on the followed fighter at x=-900.
  // Overview scale is far below the tight follow scale (FOLLOW_SCALE = 4.5).
  assert.ok(snapped.scale < followView.scale * 0.5, `overview scale ${snapped.scale} should snap wide, not stay near follow ${followView.scale}`);
  assert.ok(Math.abs(snapped.centerX) < 200, `overview should frame the group, not sit on the old subject at ${snapped.centerX}`);
});

test('an eliminated follow target snaps to its replacement rather than gliding across the arena', () => {
  const { controller, setSurvivors } = setup();
  controller.activate();
  controller.update(farFrame()); // follows survivor 1 at x=-900
  setSurvivors([0, 3]); // survivor 1 eliminated; replacement is 3 at (900, 400)
  const view = controller.update(farFrame());
  assert.equal(view.centerX, 900);
});

test('following the same moving fighter still eases instead of snapping', () => {
  const { controller } = setup();
  controller.activate();
  const f1 = farFrame();
  controller.update(f1); // survivor 1 at x=-900
  const moved: SpectatorFrameInput = {
    ...f1,
    positions: [{ x: 0, y: 0 }, { x: -700, y: 0 }, { x: 900, y: 0 }, { x: 900, y: 400 }],
  };
  const view = controller.update(moved);
  // The follow target jumped +200; an eased camera trails it, so it has not
  // arrived at -700 yet but has moved away from -900.
  assert.ok(view.centerX > -900 && view.centerX < -700, `eased centerX ${view.centerX}`);
});
