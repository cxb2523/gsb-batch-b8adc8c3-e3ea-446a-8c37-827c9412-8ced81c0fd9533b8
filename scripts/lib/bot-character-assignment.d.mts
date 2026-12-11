// Types for bot-character-assignment.mjs, so TypeScript callers (e.g.
// packages/render/test/camera-motion.test.ts) can import it under the
// repo's strict tsconfig, which has no allowJs.
import type { CharacterData } from '@bash-fighter/sim';

export function assignServerCharacters(
  matchSeed: number,
  numFighters: number,
  humanSlots?: ReadonlySet<number>,
): CharacterData[];
