import { describe, expect, it, vi } from 'vitest';
import { Vector3 } from '../../three/binds';
import { GameEvents } from '../../core/events';
import { createRng } from '../../core/prelude';
import { buildSpotter } from '../weapon/enemy-models';
import type { EnemyHost, EnemyMaterials, SegmentHit } from '../weapon/types';
import { createSpotter } from './spotter';

function makeMaterials(): EnemyMaterials {
  const mat = () => ({
    color: { setRGB: vi.fn() },
    uniforms: { uGain: { value: 0 }, uColor: { value: { setRGB: vi.fn() } } },
    clone() {
      return mat();
    },
  });
  return {
    shell: mat(),
    metal: mat(),
    glow: mat(),
    lensBase: mat(),
    disc: mat(),
    cone: mat(),
  } as unknown as EnemyMaterials;
}

function makeHost(): { host: EnemyHost; emitted: Array<[string, unknown]> } {
  const emitted: Array<[string, unknown]> = [];
  const host = {
    G: {
      player: { pos: new Vector3(0, 0, 10) },
      mats: {
        label: () => ({ aspect: 2, material: {} }),
      },
      events: {
        emit: (ev: string, data?: unknown) => emitted.push([ev, data]),
      },
      physics: {
        raycast: () => null,
        lineOfSight: () => true,
        groundHeight: () => 0,
      },
      fx: {
        sparks: vi.fn(),
        debris: vi.fn(),
        smoke: vi.fn(),
        explosion: vi.fn(),
        muzzleFlash: vi.fn(),
      },
      combat: { explode: vi.fn() },
    },
    rng: createRng(1234),
    t: 0,
    playerSpeed: 0,
    provoke: vi.fn(),
    report: vi.fn(),
    requestToken: vi.fn(() => true),
    releaseToken: vi.fn(),
    fireBolt: vi.fn(),
    think: vi.fn(),
    retire: vi.fn(),
    mergeSimple: vi.fn(),
  } as unknown as EnemyHost;
  return { host, emitted };
}

describe('spotter (9d-4b)', () => {
  it('activates, raycasts body sphere, and deactivates cleanly', () => {
    const { host } = makeHost();
    const spotter = createSpotter(host, buildSpotter(), makeMaterials(), 0);
    expect(spotter.active).toBe(false);
    expect(spotter.alive).toBe(false);

    spotter._activate(new Vector3(0, 5, 0));
    expect(spotter.active).toBe(true);
    expect(spotter.alive).toBe(true);
    expect(spotter.rig.group.visible).toBe(true);

    const hit: SegmentHit = {
      dist: 100,
      part: '',
      enemy: null,
      point: new Vector3(),
      normal: new Vector3(),
    };
    const missed = spotter._raycast(new Vector3(10, 5, 10), new Vector3(0, 0, -1), 50, hit);
    expect(missed).toBe(false);

    const struck = spotter._raycast(new Vector3(0, 5, 10), new Vector3(0, 0, -1), 50, hit);
    expect(struck).toBe(true);
    expect(hit.part).toBe('body');
    expect(hit.enemy).toBe(spotter);
    expect(hit.dist).toBeGreaterThan(8.5);
    expect(hit.dist).toBeLessThan(10);

    spotter._deactivate();
    expect(spotter.active).toBe(false);
    expect(spotter.alive).toBe(false);
    expect(spotter.rig.group.visible).toBe(false);
    expect(host.releaseToken).toHaveBeenCalledWith(spotter);
  });

  it('applies armored elite multiplier and emits EnemyKilled on lethal hit', () => {
    const { host, emitted } = makeHost();
    const spotter = createSpotter(host, buildSpotter(), makeMaterials(), 2);
    spotter._activate(new Vector3(0, 6, 0));
    spotter.elite = 'armored';
    const startHp = spotter.hp;

    const killed = spotter.damage(20, new Vector3(0, 6, 0), new Vector3(0, 0, -1), 'body');
    expect(killed).toBe(false);
    expect(spotter.hp).toBeLessThan(startHp);
    expect(spotter.hp).toBeGreaterThan(startHp - 20);
    expect(host.provoke).toHaveBeenCalledWith(spotter);

    const lethal = spotter.damage(500, new Vector3(0, 6, 0), new Vector3(0, 0, -1), 'body');
    expect(lethal).toBe(true);
    expect(spotter.alive).toBe(false);
    expect(spotter.lostRotor).toBeGreaterThanOrEqual(0);
    expect(spotter.lostRotor).toBeLessThan(4);
    expect(emitted.some(([ev]) => ev === GameEvents.EnemyKilled)).toBe(true);
  });
});
