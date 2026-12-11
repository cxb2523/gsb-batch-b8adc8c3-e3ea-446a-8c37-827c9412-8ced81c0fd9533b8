import { describe, expect, it, vi } from 'vitest';
import { Vector3 } from '../../three/binds';
import { GameEvents } from '../../core/events';
import { createRng, mergeGeometries } from '../../core/prelude';
import { ARMOR_LURCHER } from '../elites';
import { buildLurcher } from '../weapon/enemy-models';
import type { EnemyHost, EnemyMaterials, SegmentHit } from '../weapon/types';
import { createLurcher, rayCapsuleHit, raySphereHit, springDamp } from './lurcher';

function makeMaterials(): EnemyMaterials {
  const mat = () => ({
    color: { setRGB: vi.fn() },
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

function makeHost(): {
  host: EnemyHost;
  emitted: Array<[string, unknown]>;
  loop: {
    setPos: ReturnType<typeof vi.fn>;
    setGain: ReturnType<typeof vi.fn>;
    setPitch: ReturnType<typeof vi.fn>;
    stop: ReturnType<typeof vi.fn>;
  };
} {
  const emitted: Array<[string, unknown]> = [];
  const loop = {
    setPos: vi.fn(),
    setGain: vi.fn(),
    setPitch: vi.fn(),
    stop: vi.fn(),
  };
  const host = {
    G: {
      player: { pos: new Vector3(0, 0, 12) },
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
        nav: {
          isWalkable: () => true,
          findPath: () => null,
          randomPoint: (c: Vector3) => c.clone(),
        },
      },
      audio: {
        loop: vi.fn(() => loop),
      },
      fx: {
        sparks: vi.fn(),
        debris: vi.fn(),
        smoke: vi.fn(),
        dust: vi.fn(),
        explosion: vi.fn(),
        muzzleFlash: vi.fn(),
        tracer: vi.fn(),
      },
      combat: {
        explode: vi.fn(),
        enemyShot: vi.fn(() => false),
      },
    },
    rng: createRng(4321),
    list: [],
    t: 0,
    playerSpeed: 0,
    provoke: vi.fn(),
    report: vi.fn(),
    requestToken: vi.fn(() => true),
    releaseToken: vi.fn(),
    fireBolt: vi.fn(),
    think: vi.fn(),
    addWreck: vi.fn(),
    retire: vi.fn(),
    mergeSimple: (geos: unknown[]) => mergeGeometries(geos as never, false),
  } as unknown as EnemyHost;
  return { host, emitted, loop };
}

describe('lurcher (9d-4c)', () => {
  it('activates, raycasts head weak point and body capsule, and deactivates cleanly', () => {
    const { host, loop } = makeHost();
    const lurcher = createLurcher(host, buildLurcher(), makeMaterials(), 0);
    expect(lurcher.active).toBe(false);
    expect(lurcher.alive).toBe(false);

    lurcher._activate(new Vector3(0, 0, 0), { yaw: 0 });
    expect(lurcher.active).toBe(true);
    expect(lurcher.alive).toBe(true);
    expect(lurcher.rig.group.visible).toBe(true);

    // Miss completely off to the side
    const missHit: SegmentHit = {
      dist: 100,
      part: '',
      enemy: null,
      point: new Vector3(),
      normal: new Vector3(),
    };
    expect(lurcher._raycast(new Vector3(10, 1, 10), new Vector3(0, 0, -1), 50, missHit)).toBe(
      false,
    );

    // Hit head weak point directly
    const weakHit: SegmentHit = {
      dist: 100,
      part: '',
      enemy: null,
      point: new Vector3(),
      normal: new Vector3(),
    };
    const headOrigin = new Vector3(lurcher.headPos.x, lurcher.headPos.y, lurcher.headPos.z + 5);
    expect(lurcher._raycast(headOrigin, new Vector3(0, 0, -1), 50, weakHit)).toBe(true);
    expect(weakHit.part).toBe('weak');
    expect(weakHit.enemy).toBe(lurcher);

    // Hit lower body capsule from the side
    const bodyHit: SegmentHit = {
      dist: 100,
      part: '',
      enemy: null,
      point: new Vector3(),
      normal: new Vector3(),
    };
    expect(lurcher._raycast(new Vector3(5, 0.5, 0), new Vector3(-1, 0, 0), 50, bodyHit)).toBe(true);
    expect(bodyHit.part).toBe('body');
    expect(bodyHit.enemy).toBe(lurcher);

    lurcher._deactivate();
    expect(lurcher.active).toBe(false);
    expect(lurcher.alive).toBe(false);
    expect(lurcher.rig.group.visible).toBe(false);
    expect(host.releaseToken).toHaveBeenCalledWith(lurcher);
    expect(loop.stop).toHaveBeenCalledTimes(1);
  });

  it('applies armored reduction only on body hits and emits EnemyKilled on lethal damage', () => {
    const { host, emitted } = makeHost();
    const lurcher = createLurcher(host, buildLurcher(), makeMaterials(), 1);
    lurcher._activate(new Vector3(0, 0, 0), { yaw: 0 });
    lurcher.elite = 'armored';
    const hp0 = lurcher.hp;

    lurcher.damage(20, new Vector3(0, 0.6, 0), { x: 0, z: -1 }, 'body');
    expect(lurcher.hp).toBeCloseTo(hp0 - 20 * ARMOR_LURCHER, 6);

    const hp1 = lurcher.hp;
    lurcher.damage(20, new Vector3(0, 0.8, 0.4), { x: 0, z: -1 }, 'weak');
    expect(lurcher.hp).toBeCloseTo(hp1 - 20, 6);

    const killed = lurcher.damage(1000, new Vector3(0, 0.6, 0), null, 'body');
    expect(killed).toBe(true);
    expect(lurcher.alive).toBe(false);
    expect(host.addWreck).toHaveBeenCalledWith(lurcher);
    expect(emitted.some(([ev]) => ev === GameEvents.EnemyKilled)).toBe(true);
  });

  it('detonates volatile elite on death', () => {
    const { host } = makeHost();
    const lurcher = createLurcher(host, buildLurcher(), makeMaterials(), 2);
    lurcher._activate(new Vector3(1, 0, 2), { yaw: 0 });
    lurcher.elite = 'volatile';

    lurcher.damage(1000, new Vector3(1, 0.6, 2), null, 'body');
    expect(host.G.fx?.explosion).toHaveBeenCalledTimes(1);
    expect(host.G.combat.explode).toHaveBeenCalledTimes(1);
  });

  it('freezes during EMP stun and retires after corpse finishes sinking', () => {
    const { host, loop } = makeHost();
    const lurcher = createLurcher(host, buildLurcher(), makeMaterials(), 3);
    lurcher._activate(new Vector3(0, 0, 0), { yaw: 0 });
    lurcher.speed = 4;
    lurcher.stunT = 2;

    lurcher._update(0.5);
    expect(lurcher.stunT).toBeCloseTo(1.5, 6);
    expect(lurcher.speed).toBe(0);
    expect(host.releaseToken).toHaveBeenCalledWith(lurcher);
    expect(loop.setGain).toHaveBeenCalledWith(0);

    // Kill and trigger wreck sink retirement
    lurcher.damage(1000, new Vector3(0, 0.6, 0), null, 'body');
    lurcher.sink = 0.001;
    lurcher._update(3.5);
    expect(host.retire).toHaveBeenCalledWith(lurcher);
  });

  it('supports raySphereHit, rayCapsuleHit, and springDamp helpers', () => {
    const hit: SegmentHit = {
      dist: 100,
      part: '',
      enemy: null,
      point: new Vector3(),
      normal: new Vector3(),
    };
    expect(
      raySphereHit(new Vector3(0, 0, 5), new Vector3(0, 0, -1), new Vector3(0, 0, 0), 1, 20, hit),
    ).toBe(true);
    expect(hit.dist).toBeCloseTo(4, 6);

    const capHit: SegmentHit = {
      dist: 100,
      part: '',
      enemy: null,
      point: new Vector3(),
      normal: new Vector3(),
    };
    expect(
      rayCapsuleHit(
        new Vector3(3, 0, 0),
        new Vector3(-1, 0, 0),
        new Vector3(0, 0, -1),
        new Vector3(0, 0, 1),
        0.5,
        20,
        capHit,
      ),
    ).toBe(true);
    expect(capHit.dist).toBeCloseTo(2.5, 6);

    const spring = { x: 0, v: 0 };
    const next = springDamp(spring, 1, 100, 10, 0.05);
    expect(next).toBeGreaterThan(0);
    expect(spring.v).toBeGreaterThan(0);
  });
});
