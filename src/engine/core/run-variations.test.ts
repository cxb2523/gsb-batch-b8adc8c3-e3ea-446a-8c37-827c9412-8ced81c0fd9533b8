import { afterEach, describe, expect, it } from 'vitest';

import {
  applyRunVariations,
  coneGainForFlare,
  defaultRunVariations,
  defaultTelegraph,
  jitterRelays,
  lerpTeleColor,
  patchRunVariations,
  resetRunVariations,
  resolveRunVariations,
  runVariations,
} from './run-variations';

afterEach(() => {
  resetRunVariations();
});

describe('resolveRunVariations', () => {
  it('honors explicit pressure / mood / seed URL knobs', () => {
    const resolved = resolveRunVariations({
      params: { pressure: 'hot', mood: 'storm', seed: '99', relayJitter: '2.5' },
      seed: 99,
      unitRandom: () => 0,
    });
    expect(resolved.pressure.profile).toBe('hot');
    expect(resolved.mood.profile).toBe('storm');
    expect(resolved.seed).toBe(99);
    expect(resolved.layout.relayJitterM).toBe(2.5);
    expect(resolved.pressure.patrol.lurcher).toBeGreaterThan(
      defaultRunVariations.pressure.patrol.lurcher,
    );
    expect(resolved.mood.rainScale).toBeGreaterThan(1);
  });

  it('picks profiles from rng when URL omits them', () => {
    let i = 0;
    const rolls = [0.05, 0.95];
    const resolved = resolveRunVariations({
      params: { seed: '7' },
      seed: 7,
      unitRandom: () => rolls[i++] ?? 0.5,
    });
    expect(resolved.pressure.profile).toBe('calm');
    expect(resolved.mood.profile).toBe('storm');
  });
});

describe('live table + telegraph helpers', () => {
  it('apply + patch keep object identity and update nested fields', () => {
    const id = runVariations;
    applyRunVariations(
      resolveRunVariations({
        params: { pressure: 'calm', mood: 'clear', seed: '3' },
        seed: 3,
        unitRandom: () => 0,
      }),
    );
    expect(runVariations).toBe(id);
    expect(runVariations.pressure.profile).toBe('calm');
    patchRunVariations({ telegraph: { coneTeleGain: 0.9 } });
    expect(runVariations.telegraph.coneTeleGain).toBe(0.9);
    expect(runVariations.telegraph.coneIdleGain).toBe(defaultTelegraph.coneIdleGain);
  });

  it('cone gain and color ramp with flare', () => {
    expect(coneGainForFlare(0)).toBeCloseTo(runVariations.telegraph.coneIdleGain, 5);
    expect(coneGainForFlare(1)).toBeCloseTo(runVariations.telegraph.coneTeleGain, 5);
    const mid = lerpTeleColor(
      runVariations.telegraph.coneIdleColor,
      runVariations.telegraph.coneTeleColor,
      0.5,
    );
    expect(mid[0]).toBeCloseTo(
      (runVariations.telegraph.coneIdleColor[0] + runVariations.telegraph.coneTeleColor[0]) / 2,
      5,
    );
  });

  it('jitters relays in xz and mirrors mesh position', () => {
    const relays = [
      { pos: { x: 0, y: 1, z: 0 }, object: { position: { x: 0, y: 1, z: 0 } } },
      { pos: { x: 10, y: 0, z: 10 }, object: { position: { x: 10, y: 0, z: 10 } } },
    ];
    let n = 0;
    const seq = [0.25, 0.75, 0, 1];
    jitterRelays(relays, () => seq[n++] ?? 0.5, 2);
    expect(relays[0]?.pos.x).not.toBe(0);
    expect(relays[0]?.pos.y).toBe(1);
    expect(relays[0]?.object?.position.x).toBe(relays[0]?.pos.x);
    expect(relays[0]?.object?.position.z).toBe(relays[0]?.pos.z);
    expect(Math.abs(relays[0]?.pos.x ?? 0)).toBeLessThanOrEqual(2.0001);
  });
});

describe('weather moods', () => {
  it('keeps the original sky for wet and grows clouds and overcast towards storm', () => {
    const mood = (m: string) => resolveRunVariations({ params: { mood: m, seed: '1' } }).mood;
    expect(mood('wet')).toMatchObject({ cloudCover: 0, overcast: 0 });
    expect(mood('clear').cloudCover).toBeLessThan(0);
    expect(mood('clear').overcast).toBe(0);
    expect(mood('storm').cloudCover).toBeGreaterThan(0);
    expect(mood('storm').overcast).toBeGreaterThan(0.5);
  });
});
