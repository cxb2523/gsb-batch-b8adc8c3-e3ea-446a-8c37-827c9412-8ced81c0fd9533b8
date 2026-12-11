import { afterEach, describe, expect, it } from 'vitest';

import {
  burstPitchScale,
  defaultHandfeel,
  firePitchImpulse,
  fireRecoilScale,
  fireYawImpulse,
  handfeel,
  hitMarkerProfile,
  patchHandfeel,
  resetHandfeel,
  resolveHitMarkerKind,
  shotIntervalSec,
  targetSpreadCone,
} from './handfeel';

afterEach(() => {
  resetHandfeel();
});

describe('handfeel table', () => {
  it('starts from sweeter defaults and resets cleanly', () => {
    expect(handfeel.weapon.recoilPitch).toBe(defaultHandfeel.weapon.recoilPitch);
    patchHandfeel({ weapon: { recoilPitch: 0.02 } });
    expect(handfeel.weapon.recoilPitch).toBe(0.02);
    resetHandfeel();
    expect(handfeel.weapon.recoilPitch).toBe(defaultHandfeel.weapon.recoilPitch);
  });

  it('patches nested hit-marker profiles without dropping siblings', () => {
    patchHandfeel({ hitMarker: { kill: { durationMs: 900 } } });
    expect(handfeel.hitMarker.kill.durationMs).toBe(900);
    expect(handfeel.hitMarker.kill.scale).toBe(defaultHandfeel.hitMarker.kill.scale);
    expect(handfeel.hitMarker.hit.durationMs).toBe(defaultHandfeel.hitMarker.hit.durationMs);
  });
});

describe('fire recoil helpers', () => {
  it('scales down under ADS and crouch', () => {
    const hip = fireRecoilScale(0, false);
    const ads = fireRecoilScale(1, false);
    const crouch = fireRecoilScale(0, true);
    expect(hip).toBeCloseTo(1, 5);
    expect(ads).toBeCloseTo(handfeel.weapon.adsRecoilScale, 5);
    expect(crouch).toBeCloseTo(handfeel.weapon.crouchRecoilScale, 5);
    expect(ads).toBeLessThan(hip);
  });

  it('softens pitch after sustained burst', () => {
    expect(burstPitchScale(1)).toBe(1);
    expect(burstPitchScale(handfeel.weapon.burstFullUntil)).toBe(1);
    expect(burstPitchScale(handfeel.weapon.burstFullUntil + 1)).toBe(
      handfeel.weapon.burstLateScale,
    );
  });

  it('keeps pitch impulse positive and yaw centered around zero early', () => {
    const pitch = firePitchImpulse(1, 1, 0.5);
    expect(pitch).toBeGreaterThan(0);
    const yawLo = fireYawImpulse(1, 1, 0, 0);
    const yawHi = fireYawImpulse(1, 1, 1, 0);
    expect(yawLo).toBeLessThan(0);
    expect(yawHi).toBeGreaterThan(0);
    expect(Math.abs(yawLo)).toBeCloseTo(Math.abs(yawHi), 5);
  });
});

describe('spread + hit markers', () => {
  it('tightens cone under ADS and opens when airborne', () => {
    const hip = targetSpreadCone({
      adsE: 0,
      speedNorm: 0,
      bloom: 0,
      airborne: false,
      crouching: false,
    });
    const ads = targetSpreadCone({
      adsE: 1,
      speedNorm: 0,
      bloom: 0,
      airborne: false,
      crouching: false,
    });
    const air = targetSpreadCone({
      adsE: 0,
      speedNorm: 0,
      bloom: 0,
      airborne: true,
      crouching: false,
    });
    expect(ads).toBeLessThan(hip);
    expect(air).toBeGreaterThan(hip);
    expect(hip).toBeCloseTo(handfeel.weapon.spreadHip, 5);
  });

  it('resolves hit-marker kinds and profiles', () => {
    expect(resolveHitMarkerKind({ killed: true })).toBe('kill');
    expect(resolveHitMarkerKind({ weak: true })).toBe('weak');
    expect(resolveHitMarkerKind({ part: 'weak' })).toBe('weak');
    expect(resolveHitMarkerKind({})).toBe('hit');
    expect(hitMarkerProfile('kill').durationMs).toBeGreaterThan(hitMarkerProfile('hit').durationMs);
    expect(hitMarkerProfile('weak').scale).toBeGreaterThan(hitMarkerProfile('hit').scale);
  });

  it('derives shot interval from rpm', () => {
    expect(shotIntervalSec(720)).toBeCloseTo(60 / 720, 8);
    expect(shotIntervalSec(0)).toBe(60);
  });
});
