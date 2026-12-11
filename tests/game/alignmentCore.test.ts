import { describe, expect, it } from 'vitest';
import { computeTokenAlignment, getAlignmentKey } from '../../src/game/tokens/alignmentCore';
import { defaultTokenAlignmentData, getTokenAlignmentData } from '../../src/game/tokens/alignmentData';
import type { TPlayerColour, TTokenAlignmentData } from '../../src/types';

function token(colour: TPlayerColour, id: number, x: number, y: number) {
  return { colour, id, coordinates: { x, y } };
}

describe('Test tokens/alignmentCore', () => {
  describe('computeTokenAlignment', () => {
    it('gives a token alone on a tile the full-size default alignment', () => {
      const result = computeTokenAlignment([token('blue', 0, 6, 13)]);

      expect(result.get(getAlignmentKey('blue', 0))).toEqual(defaultTokenAlignmentData);
    });

    it('shrinks and spreads a stack according to its real size', () => {
      const tokens = [token('blue', 0, 6, 13), token('blue', 1, 6, 13), token('blue', 2, 6, 13)];

      const result = computeTokenAlignment(tokens);
      const expected = getTokenAlignmentData(3);

      tokens.forEach((t, i) => {
        expect(result.get(getAlignmentKey(t.colour, t.id))).toEqual(expected[i]);
      });
    });

    it('re-expands the remaining tokens when one leaves a previously crowded tile', () => {
      const crowded = [token('blue', 0, 6, 13), token('blue', 1, 6, 13), token('blue', 2, 6, 13)];
      const before = computeTokenAlignment(crowded);

      const after = computeTokenAlignment([
        token('blue', 1, 6, 13),
        token('blue', 2, 6, 13),
        token('blue', 0, 7, 13),
      ]);

      const expectedTwo = getTokenAlignmentData(2);
      expect(after.get(getAlignmentKey('blue', 1))).toEqual(expectedTwo[0]);
      expect(after.get(getAlignmentKey('blue', 2))).toEqual(expectedTwo[1]);
      // The token that moved away is alone again -> full size.
      expect(after.get(getAlignmentKey('blue', 0))).toEqual(defaultTokenAlignmentData);
      // And it is no longer holding a shrunken slot on the old tile.
      expect(before.get(getAlignmentKey('blue', 0))).not.toEqual(defaultTokenAlignmentData);
    });

    it('lays out a mixed-colour stack from all players by real count', () => {
      const tokens = [
        token('blue', 0, 2, 8),
        token('red', 0, 2, 8),
        token('green', 0, 2, 8),
        token('yellow', 0, 2, 8),
      ];

      const result = computeTokenAlignment(tokens);
      const expected = getTokenAlignmentData(4);

      tokens.forEach((t, i) => {
        expect(result.get(getAlignmentKey(t.colour, t.id))).toEqual(expected[i]);
      });
    });

    it('handles an empty board without throwing', () => {
      expect(computeTokenAlignment([]).size).toBe(0);
    });

    it('degrades gracefully instead of throwing when a tile somehow exceeds 16 tokens', () => {
      const tokens = Array.from({ length: 17 }, (_, i) => token('blue', i, 3, 3));

      expect(() => computeTokenAlignment(tokens)).not.toThrow();
      // Every token still gets a finite alignment entry.
      const result = computeTokenAlignment(tokens);
      expect(result.size).toBe(17);
      for (const value of result.values()) {
        expect(Number.isFinite(value.xOffset)).toBe(true);
        expect(Number.isFinite(value.scaleFactor)).toBe(true);
      }
    });
  });

  describe('defaultTokenAlignmentData', () => {
    it('is not mutated by later computation', () => {
      computeTokenAlignment([token('blue', 0, 1, 1), token('blue', 1, 1, 1)]);
      expect(defaultTokenAlignmentData).toEqual<TTokenAlignmentData>({
        xOffset: 0,
        yOffset: 0,
        scaleFactor: 1,
      });
    });
  });
});
