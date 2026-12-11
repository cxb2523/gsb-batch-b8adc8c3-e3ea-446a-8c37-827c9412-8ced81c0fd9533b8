import { describe, expect, it } from 'vitest';
import { Quaternion, Vector3 } from '../../three/binds';
import {
  buildPistolReloadPlans,
  buildReloadPlans,
  buildSmgReloadPlans,
  fromRotationVector,
  magStateAt,
  rotationVector,
  sampleKeys,
  type HandPose,
  type ReloadPlan,
} from './reload-anim';

const pose = (x: number, y: number, z: number, ax = 0, ay = 0, az = 0): HandPose => ({
  p: new Vector3(x, y, z),
  q: new Quaternion().setFromAxisAngle(new Vector3(ax, ay, az).normalize(), Math.hypot(ax, ay, az)),
});

const rig = {
  rest: pose(-0.04, -0.08, -0.2, 0, 0, 1.5),
  grip: pose(-0.03, -0.12, -0.07, 0.3, 0, 1.4),
  handle: pose(-0.05, -0.01, -0.07, 0.6, 0, 1.6),
  well: new Vector3(0, -0.02, -0.066),
  magAxis: new Vector3(0, -1, 0),
  magPull: 0.07,
  magRake: 0.2,
  left: new Vector3(-1, 0, 0),
  pouch: new Vector3(-0.15, -0.4, 0.1),
  rackTravel: 0.055,
  showWell: [-0.05, 0.08, 0, 0.2, 0.1, -0.6],
  showLeft: [0.01, 0.02, 0, 0.1, 0.2, 0.3],
  down: new Vector3(0.5, -0.85, 0).normalize(),
};
const plans = buildReloadPlans(rig);
const both: [string, ReloadPlan][] = [
  ['tactical', plans.tactical],
  ['empty', plans.empty],
];

describe('reload animation curves', () => {
  it('passes through every key at its time', () => {
    const keys = [
      { t: 0, v: [0, 0] },
      { t: 0.3, v: [1, -2] },
      { t: 0.5, v: [0.5, 4], hold: true },
      { t: 1, v: [2, 0] },
    ];
    for (const k of keys) {
      expect(sampleKeys(keys, k.t, [])).toEqual(k.v.map((x) => expect.closeTo(x, 9)));
    }
  });

  it('keeps moving through a plain key and stops at a hold key', () => {
    const keys = [
      { t: 0, v: [0] },
      { t: 1, v: [1] },
      { t: 2, v: [2], hold: true },
      { t: 3, v: [0] },
    ];
    const speed = (t: number) =>
      (sampleKeys(keys, t + 1e-4, [])[0]! - sampleKeys(keys, t - 1e-4, [])[0]!) / 2e-4;
    expect(Math.abs(speed(1))).toBeGreaterThan(0.5);
    expect(Math.abs(speed(2))).toBeLessThan(1e-3);
  });

  it('round-trips a rotation through its rotation vector', () => {
    const rest = rig.rest.q,
      q = rig.handle.q,
      back = fromRotationVector(rest, rotationVector(rest, q), new Quaternion());
    expect(Math.abs(back.dot(q))).toBeCloseTo(1, 9);
  });
});

describe.each(both)('%s reload plan', (_name, plan) => {
  it('starts and ends with the hand at rest and the rifle unmoved', () => {
    const start = sampleKeys(plan.hand, 0, []),
      end = sampleKeys(plan.hand, plan.T, []);
    for (const v of [start, end]) {
      expect(v.slice(0, 3)).toEqual([...rig.rest.p.toArray()].map((x) => expect.closeTo(x, 9)));
      expect(Math.hypot(v[3]!, v[4]!, v[5]!)).toBeCloseTo(0, 9);
    }
    expect(sampleKeys(plan.rifle, plan.T, []).every((x) => Math.abs(x) < 1e-9)).toBe(true);
  });

  it('fires its cues in order, inside the reload', () => {
    const order = [
      plan.cues.magout,
      plan.cues.magin,
      plan.cues.tap,
      plan.cues.bolt ?? plan.cues.tap,
    ];
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    expect(order.at(-1)!).toBeLessThan(plan.T);
  });

  it('has the magazine back in the rifle at magin and at the end', () => {
    expect(magStateAt(plan, plan.cues.magin)).toBe('gun');
    expect(magStateAt(plan, plan.T)).toBe('gun');
    expect(magStateAt(plan, plan.cues.magout + 0.01)).not.toBe('gun');
  });

  it('seats the magazine with the hand exactly on the grip pose', () => {
    const v = sampleKeys(plan.hand, plan.cues.magin, []);
    expect(v.slice(0, 3)).toEqual([...rig.grip.p.toArray()].map((x) => expect.closeTo(x, 9)));
  });

  it('moves the hand without jumps', () => {
    const step = 1 / 240;
    let prev = sampleKeys(plan.hand, 0, []);
    for (let t = step; t <= plan.T; t += step) {
      const v = sampleKeys(plan.hand, t, []);
      // Per frame (240 Hz) position delta ≤ 2 cm → 4.8 m/s max
      expect(Math.hypot(v[0]! - prev[0]!, v[1]! - prev[1]!, v[2]! - prev[2]!)).toBeLessThan(0.02);
      prev = v;
    }
  });

  it('produces rifle counter-motion and directional camera cues across the reload', () => {
    expect(plan.rifle.length).toBeGreaterThanOrEqual(10);
    expect(plan.camCues.length).toBeGreaterThanOrEqual(4);
    for (let i = 1; i < plan.camCues.length; i += 1) {
      expect(plan.camCues[i]!.t).toBeGreaterThanOrEqual(plan.camCues[i - 1]!.t);
      expect(plan.camCues[i]!.t).toBeLessThan(plan.T);
    }
    // Rifle should actively shift during mag-out / mag-in rather than sitting frozen.
    const atMagOut = sampleKeys(plan.rifle, plan.cues.magout, []);
    const atTap = sampleKeys(plan.rifle, plan.cues.tap, []);
    expect(Math.hypot(...atMagOut)).toBeGreaterThan(0.05);
    expect(Math.hypot(...atTap)).toBeGreaterThan(0.05);
  });

  it('blends left-hand pose weights cleanly from rest through mag/slap/(rack) and back to rest', () => {
    expect(sampleKeys(plan.handPose, 0, [])).toEqual([0, 0, 0]);
    expect(sampleKeys(plan.handPose, plan.T, [])).toEqual([0, 0, 0]);
    const atTap = sampleKeys(plan.handPose, plan.cues.tap, []);
    expect(atTap[1]!).toBeGreaterThan(0.8);
    if (plan.rack) {
      const midRack = sampleKeys(plan.handPose, (plan.rack.grab + plan.rack.pulled) * 0.5, []);
      expect(midRack[2]!).toBeGreaterThan(0.8);
    }
  });
});

describe('reload easing profiles', () => {
  it('supports snappy, outBack overshoot, and anticipation easing while hitting endpoints', () => {
    const keys = [
      { t: 0, v: [0], hold: true },
      { t: 0.5, v: [1], ease: 'snappy' as const },
      { t: 1.0, v: [0], ease: 'outBack' as const },
      { t: 1.5, v: [1], ease: 'anticipation' as const },
    ];
    for (const k of keys) {
      expect(sampleKeys(keys, k.t, [])[0]).toBeCloseTo(k.v[0]!, 9);
    }
    // Snappy accelerates early (> 0.5 at midpoint)
    expect(sampleKeys(keys, 0.25, [])[0]!).toBeGreaterThan(0.75);
    // outBack briefly overshoots past 0 (< 0) before settling
    expect(sampleKeys(keys, 0.85, [])[0]!).toBeLessThan(0);
    // anticipation dips slightly negative before moving toward +1
    expect(sampleKeys(keys, 1.045, [])[0]!).toBeLessThan(0);
  });
});

const pistol = buildPistolReloadPlans(rig);
const smg = buildSmgReloadPlans(rig);
const styled: [string, ReloadPlan][] = [
  ['pistol tactical', pistol.tactical],
  ['pistol empty', pistol.empty],
  ['smg empty', smg.empty],
];

describe.each(styled)('%s reload plan', (_name, plan) => {
  it('starts and ends at rest, with the magazine back in the gun', () => {
    for (const t of [0, plan.T]) {
      const v = sampleKeys(plan.hand, t, []);
      expect(v.slice(0, 3)).toEqual([...rig.rest.p.toArray()].map((x) => expect.closeTo(x, 9)));
    }
    expect(sampleKeys(plan.rifle, plan.T, []).every((x) => Math.abs(x) < 1e-9)).toBe(true);
    expect(magStateAt(plan, plan.cues.magin)).toBe('gun');
    expect(magStateAt(plan, plan.T)).toBe('gun');
    expect(magStateAt(plan, plan.cues.magout + 0.01)).not.toBe('gun');
  });

  it('fires cues in order inside the reload, camera cues included', () => {
    const order = [
      plan.cues.magout,
      plan.cues.magin,
      plan.cues.tap,
      plan.cues.bolt ?? plan.cues.tap,
    ];
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    expect(order.at(-1)!).toBeLessThan(plan.T);
    for (let i = 1; i < plan.camCues.length; i += 1) {
      expect(plan.camCues[i]!.t).toBeGreaterThanOrEqual(plan.camCues[i - 1]!.t);
    }
  });

  it('moves the hand without jumps', () => {
    const step = 1 / 240;
    let prev = sampleKeys(plan.hand, 0, []);
    for (let t = step; t <= plan.T; t += step) {
      const v = sampleKeys(plan.hand, t, []);
      expect(Math.hypot(v[0]! - prev[0]!, v[1]! - prev[1]!, v[2]! - prev[2]!)).toBeLessThan(0.02);
      prev = v;
    }
  });
});

describe('reload styles', () => {
  it('gives the pistol a shorter reload than the rifle, and drops its magazine at once', () => {
    expect(pistol.tactical.T).toBeLessThan(plans.tactical.T);
    expect(pistol.empty.T).toBeLessThan(plans.empty.T);
    expect(pistol.tactical.cues.magout).toBeLessThan(0.1);
    expect(pistol.empty.rack).toBeUndefined();
  });

  it('releases the SMG bolt on the strike, after the pull', () => {
    expect(smg.empty.rack).toBeDefined();
    expect(smg.empty.cues.bolt!).toBeCloseTo(smg.empty.rack!.release, 9);
    expect(smg.empty.rack!.release).toBeGreaterThan(smg.empty.rack!.pulled);
  });
});
