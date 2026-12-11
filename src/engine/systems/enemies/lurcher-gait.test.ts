import { describe, expect, it } from 'vitest';
import {
  createGait,
  GAIT,
  type GaitFoot,
  legFoot,
  type LegDims,
  neutralFoot,
  solveLeg,
  stepGait,
  supportAttitude,
} from './lurcher-gait';

const DIMS: LegDims = {
  hipX: 0.24,
  hipY: -0.06,
  hipZ: 0.36,
  l0: 0.07,
  thighLen: 0.36,
  shinLen: 0.4,
  footX: 0.44,
  footZ: [0.42, 0.42, -0.44, -0.44],
  side: [1, -1, 1, -1],
  fore: [1, 1, -1, -1],
  footR: 0.06,
};
const UPPER = DIMS.thighLen,
  LOWER = DIMS.shinLen - DIMS.footR * 0.6;

describe('solveLeg', () => {
  it('solved angles place feet on targets', () => {
    for (let i = 0; i < 500; i += 1) {
      const side = i % 2 ? 1 : -1,
        target = {
          x: side * (0.05 + ((i * 37) % 100) / 400),
          y: -0.3 - ((i * 53) % 100) / 300,
          z: (((i * 71) % 100) - 50) / 200,
        },
        angles = solveLeg(
          { abd: 0, hip: 0, knee: 0, reach: 0 },
          target.x,
          target.y,
          target.z,
          side,
          DIMS.l0,
          UPPER,
          LOWER,
        );
      if (angles.reach > 0.9) continue;
      const foot = legFoot(angles, side, DIMS.l0, UPPER, LOWER);
      expect(foot.x).toBeCloseTo(target.x, 6);
      expect(foot.y).toBeCloseTo(target.y, 6);
      expect(foot.z).toBeCloseTo(target.z, 6);
      // knee bends backward
      expect(angles.knee).toBeLessThan(0);
    }
  });

  it('unreachable target: leg straightens toward but not past limit; smoother as distance grows', () => {
    const angles = (y: number) =>
      solveLeg({ abd: 0, hip: 0, knee: 0, reach: 0 }, 0.07, y, 0, 1, DIMS.l0, UPPER, LOWER).knee;
    const near = angles(-0.68),
      far = angles(-0.75),
      farther = angles(-1.5);
    expect(near).toBeLessThan(far);
    expect(far).toBeLessThan(farther);
    expect(farther).toBeLessThan(0);
    // soft limit: small delta from limit start → small angle change
    expect(Math.abs(angles(-0.7) - angles(-0.701))).toBeLessThan(0.05);
  });
});

const makeFeet = (yaw = 0): GaitFoot[] =>
  [0, 1, 2, 3].map((leg) => {
    const p = neutralFoot({ x: 0, y: 0, z: 0 }, leg, DIMS, 0, 0, yaw);
    return { p, from: { ...p }, to: { ...p } };
  });
const flat = () => 0;

/** Body moves at speed along +z for seconds; record each foot touchdown time. */
const walk = (speed: number, seconds: number) => {
  const gait = createGait(),
    feet = makeFeet(),
    landings: number[][] = [[], [], [], []],
    dt = 1 / 60;
  let z = 0;
  for (let t = 0; t < seconds; t += dt) {
    z += speed * dt;
    const landed = stepGait(
      gait,
      feet,
      { x: 0, y: 0, z, yaw: 0, velX: 0, velZ: speed, yawRate: 0 },
      DIMS,
      flat,
      dt,
    );
    for (let leg = 0; leg < 4; leg += 1) if (landed & (1 << leg)) landings[leg]!.push(t);
  }
  return { gait, feet, landings, z };
};

describe('stepGait', () => {
  it('trot diagonal pairs: LF+RR land together, other pair half cycle off', () => {
    const { landings } = walk(2, 4);
    expect(landings[0]!.length).toBeGreaterThan(3);
    for (let i = 0; i < landings[0]!.length; i += 1) {
      expect(landings[3]![i]).toBeCloseTo(landings[0]![i]!, 5);
    }
    expect(landings[1]![0]).not.toBeCloseTo(landings[0]![0]!, 2);
  });

  it('faster run raises step rate', () => {
    const slow = walk(1, 4).landings[0]!.length,
      fast = walk(4.5, 4).landings[0]!.length;
    expect(fast).toBeGreaterThan(slow);
  });

  it('feet track body: steady run keeps each foot within half a stride of neutral', () => {
    const { feet, z } = walk(4.5, 3);
    for (let leg = 0; leg < 4; leg += 1) {
      const n = neutralFoot({ x: 0, y: 0, z: 0 }, leg, DIMS, 0, z, 0);
      expect(Math.hypot(feet[leg]!.p.x - n.x, feet[leg]!.p.z - n.z)).toBeLessThan(
        GAIT.stride.max / 2,
      );
    }
  });

  it('speed spikes (lunge, stun): feet move small steps per frame, no teleport', () => {
    const gait = createGait(),
      feet = makeFeet(),
      dt = 1 / 60;
    let z = 0,
      worst = 0;
    // 2 m/s trot → 9.5 m/s lunge 0.36 s → sudden stop
    const plan = [
      [2, 1.5],
      [9.5, 0.36],
      [0, 1],
    ] as const;
    for (const [speed, seconds] of plan) {
      for (let t = 0; t < seconds; t += dt) {
        z += speed * dt;
        const before = feet.map((f) => ({ ...f.p }));
        stepGait(
          gait,
          feet,
          { x: 0, y: 0, z, yaw: 0, velX: 0, velZ: speed, yawRate: 0 },
          DIMS,
          flat,
          dt,
        );
        feet.forEach((f, i) => {
          worst = Math.max(worst, Math.hypot(f.p.x - before[i]!.x, f.p.z - before[i]!.z));
        });
      }
    }
    // at 9.5 m/s body moves ~0.16 m/frame; feet swing multiple body deltas — teleport would be a full stride (1 m+)
    expect(worst).toBeLessThan(0.8);
  });

  it('idle with feet at neutral: no shuffling', () => {
    const gait = createGait(),
      feet = makeFeet();
    let landed = 0;
    for (let i = 0; i < 120; i += 1) {
      landed |= stepGait(
        gait,
        feet,
        { x: 0, y: 0, z: 0, yaw: 0, velX: 0, velZ: 0, yawRate: 0 },
        DIMS,
        flat,
        1 / 60,
      );
    }
    expect(landed).toBe(0);
  });

  it('stop with feet off neutral: shuffle into place then hold', () => {
    const gait = createGait(),
      feet = makeFeet(),
      still = { x: 0, y: 0, z: 0.25, yaw: 0, velX: 0, velZ: 0, yawRate: 0 };
    let steps = 0;
    for (let i = 0; i < 600; i += 1)
      if (stepGait(gait, feet, still, DIMS, flat, 1 / 60)) steps += 1;
    expect(steps).toBeGreaterThan(0);
    for (let leg = 0; leg < 4; leg += 1) {
      const n = neutralFoot({ x: 0, y: 0, z: 0 }, leg, DIMS, 0, 0.25, 0);
      expect(Math.hypot(feet[leg]!.p.x - n.x, feet[leg]!.p.z - n.z)).toBeLessThan(0.1);
    }
    let later = 0;
    for (let i = 0; i < 120; i += 1) later |= stepGait(gait, feet, still, DIMS, flat, 1 / 60);
    expect(later).toBe(0);
  });

  it('steps: landing foot snaps to ground height', () => {
    const gait = createGait(),
      feet = makeFeet(),
      step = (_x: number, z: number) => (z > 0.6 ? 0.2 : 0);
    let z = 0;
    for (let t = 0; t < 2; t += 1 / 60) {
      z += 2 / 60;
      stepGait(
        gait,
        feet,
        { x: 0, y: 0, z, yaw: 0, velX: 0, velZ: 2, yawRate: 0 },
        DIMS,
        step,
        1 / 60,
      );
    }
    for (const foot of feet) if (foot.p.z > 0.7) expect(foot.p.y).toBeGreaterThan(0.1);
  });
});

const att = () => ({ pitch: 0, roll: 0, height: 0 });

describe('supportAttitude', () => {
  it('flat ground: zero pitch and roll', () => {
    const a = supportAttitude(att(), makeFeet(), 0, 0, 0);
    expect(a.pitch).toBeCloseTo(0);
    expect(a.roll).toBeCloseTo(0);
  });

  it('higher ahead pitches up (negative pitch); higher left rolls positive; invariant to yaw', () => {
    for (const yaw of [0, 1.2, -2.5]) {
      const feet = makeFeet(yaw);
      feet[0]!.p.y = feet[1]!.p.y = 0.1;
      const up = supportAttitude(att(), feet, 0, 0, yaw);
      expect(up.pitch).toBeLessThan(0);
      expect(up.roll).toBeCloseTo(0, 5);
      const side = makeFeet(yaw);
      side[0]!.p.y = side[2]!.p.y = 0.1;
      expect(supportAttitude(att(), side, 0, 0, yaw).roll).toBeGreaterThan(0);
    }
  });
});
