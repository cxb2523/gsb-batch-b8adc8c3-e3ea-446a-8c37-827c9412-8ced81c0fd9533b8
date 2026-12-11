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
