import { describe, expect, it, vi } from 'vitest';

import { Vector3 } from '../three/binds';
import { createMastFight, MAST_TUNE, type MastHooks, type MastLevel } from './finale';

const makeMast = (): MastLevel => ({
  prop: { userData: { setState: vi.fn(), setCore: vi.fn() } },
  pos: new Vector3(0, 0, 0),
  cores: [new Vector3(0, 6, -1.1), new Vector3(-1.1, 6, 0), new Vector3(1.1, 6, 0)],
  head: new Vector3(0, 13.4, 0),
  coreHp: 100,
  escapeSeconds: 10,
});
const makeHooks = (seen = true): MastHooks => ({
  lineOfSight: () => seen,
  onSpotted: vi.fn(),
  callSpotter: vi.fn(),
  onCore: vi.fn(),
  onDown: vi.fn(),
  onTimeout: vi.fn(),
});
/** 20 m from the south towards the zero core. */
const shotAtCore = (mast: MastLevel) => {
  const origin = new Vector3(0, 6, -20);
  return { origin, dir: mast.cores[0]!.clone().sub(origin).normalize() };
};
const player = (x: number, z: number) => ({ pos: new Vector3(x, 0, z), alive: true });

describe('mast finale', () => {
  it('only takes hits on its cores once the fight has started', () => {
    const mast = makeMast(),
      fight = createMastFight(mast, makeHooks()),
      { origin, dir } = shotAtCore(mast);
    expect(fight.raycast(origin, dir, 100)).toBeNull();
    fight.start();
    const hit = fight.raycast(origin, dir, 100);
    expect(hit?.dist).toBeCloseTo(18.9 - MAST_TUNE.coreHitR, 2);
    // The scene is off the core.
    expect(fight.raycast(origin, dir, 5)).toBeNull();
  });

  it('falls after every core is destroyed and starts the escape clock', () => {
    const mast = makeMast(),
      hooks = makeHooks(),
      fight = createMastFight(mast, hooks);
    fight.start();
    expect(fight.damage(0, 60)).toBe(false);
    expect(fight.damage(0, 60)).toBe(true);
    expect(hooks.onCore).toHaveBeenLastCalledWith(2, mast.cores[0]);
    // I'll take the bullet.
    const { origin, dir } = shotAtCore(mast);
    expect(fight.raycast(origin, dir, 100)).toBeNull();
    fight.damage(1, 100);
    fight.damage(2, 100);
    expect(hooks.onDown).toHaveBeenCalledTimes(1);
    expect(fight.state.phase).toBe('escape');
    expect(mast.prop.userData['setState']).toHaveBeenLastCalledWith('down');
  });

  it('pauses the escape clock while boarding and fails when it runs out', () => {
    const mast = makeMast(),
      hooks = makeHooks(),
      fight = createMastFight(mast, hooks);
    fight.start();
    [0, 1, 2].forEach((i) => fight.damage(i, 100));
    fight.update(4, player(30, 30), false);
    expect(fight.state.escapeLeft).toBeCloseTo(6);
    fight.update(4, player(30, 30), true);
    expect(fight.state.escapeLeft).toBeCloseTo(6);
    expect(hooks.onTimeout).not.toHaveBeenCalled();
    fight.update(7, player(30, 30), false);
    expect(hooks.onTimeout).toHaveBeenCalledTimes(1);
  });

  it('locks onto a player its sweeping light falls on and calls spotters', () => {
    const mast = makeMast(),
      hooks = makeHooks(),
      fight = createMastFight(mast, hooks);
    fight.start();
    // The beam starts with yaw 0 (+z): 20 m in +z will be photographed first
    fight.update(0.05, player(0, 20), false);
    expect(hooks.onSpotted).toHaveBeenCalledTimes(1);
    expect(fight.state.locked).toBe(true);
    for (let t = 0; t < MAST_TUNE.firstCall + 0.1; t += 0.1) {
      fight.update(0.1, player(0, 20), false);
    }
    expect(hooks.callSpotter).toHaveBeenCalledTimes(1);
  });

  it('does not see a player behind cover', () => {
    const mast = makeMast(),
      hooks = makeHooks(false),
      fight = createMastFight(mast, hooks);
    fight.start();
    fight.update(0.05, player(0, 20), false);
    expect(hooks.onSpotted).not.toHaveBeenCalled();
  });

  it('rearms on reset', () => {
    const mast = makeMast(),
      fight = createMastFight(mast, makeHooks());
    fight.start();
    [0, 1, 2].forEach((i) => fight.damage(i, 100));
    fight.reset();
    expect(fight.state.phase).toBe('idle');
    expect(fight.coresLeft()).toBe(3);
    expect(fight.state.escapeLeft).toBe(10);
  });
});
