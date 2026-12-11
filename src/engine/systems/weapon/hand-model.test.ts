import { describe, expect, it } from 'vitest';
import {
  buildArmSegment,
  buildHand,
  SUPPORT_HAND,
  SUPPORT_MAG_HAND,
  SUPPORT_RACK_HAND,
  SUPPORT_SLAP_HAND,
  TRIGGER_HAND,
  TRIGGER_INDEX,
} from './hand-model';

describe('hand-model morph topology', () => {
  it('keeps identical vertex counts across all 4 support hand poses (with and without sleeves)', () => {
    for (const includeSleeve of [true, false]) {
      const rest = buildHand(SUPPORT_HAND, undefined, includeSleeve);
      const mag = buildHand(SUPPORT_MAG_HAND, undefined, includeSleeve);
      const slap = buildHand(SUPPORT_SLAP_HAND, undefined, includeSleeve);
      const rack = buildHand(SUPPORT_RACK_HAND, undefined, includeSleeve);

      const fabCount = rest.fabric.getAttribute('position')?.count ?? 0;
      const armCount = rest.armor.getAttribute('position')?.count ?? 0;
      expect(fabCount).toBeGreaterThan(0);
      expect(armCount).toBeGreaterThan(0);

      for (const pose of [mag, slap, rack]) {
        expect(pose.fabric.getAttribute('position')?.count).toBe(fabCount);
        expect(pose.armor.getAttribute('position')?.count).toBe(armCount);
      }
    }
  });

  it('builds valid detached arm sleeve segments along +Y with optional ribbed cuff', () => {
    const upper = buildArmSegment(0.28, 0.052, 0.044, false);
    const lower = buildArmSegment(0.26, 0.044, 0.035, true);
    const upperPos = upper.getAttribute('position');
    const lowerPos = lower.getAttribute('position');
    expect(upperPos?.count ?? 0).toBeGreaterThan(0);
    expect(lowerPos?.count ?? 0).toBeGreaterThan(upperPos?.count ?? 0);
    expect(upper.getAttribute('normal')?.count).toBe(upperPos?.count);
    expect(lower.getAttribute('normal')?.count).toBe(lowerPos?.count);
    expect(lower.getAttribute('color')?.count).toBe(lowerPos?.count);
  });

  it('winds the trigger finger outward on both hands', () => {
    // A closed mesh wound outward has positive signed volume (sum of a · (b × c) / 6 over its triangles)
    const signedVolume = (geo: import('../../three/binds').BufferGeometry): number => {
      const pos = geo.getAttribute('position')!,
        idx = geo.index,
        n = (idx ? idx.count : pos.count) / 3;
      let v = 0;
      for (let t = 0; t < n; t += 1) {
        const [a, b, c] = [0, 1, 2].map((k) => {
          const i = idx ? idx.getX(t * 3 + k) : t * 3 + k;
          return [pos.getX(i), pos.getY(i), pos.getZ(i)] as const;
        }) as unknown as [readonly number[], readonly number[], readonly number[]];
        v +=
          (a[0]! * (b[1]! * c[2]! - b[2]! * c[1]!) -
            a[1]! * (b[0]! * c[2]! - b[2]! * c[0]!) +
            a[2]! * (b[0]! * c[1]! - b[1]! * c[0]!)) /
          6;
      }
      return v;
    };
    for (const side of ['right', 'left'] as const) {
      const hand = buildHand({ ...TRIGGER_HAND, side }, TRIGGER_INDEX, false);
      for (const pose of hand.index!) {
        expect(signedVolume(pose)).toBeGreaterThan(0);
      }
    }
  });
});
