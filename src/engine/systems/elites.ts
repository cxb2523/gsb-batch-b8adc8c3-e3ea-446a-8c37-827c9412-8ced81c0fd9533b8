/**
 * Elite enemies: base hounds and spotters roll an affix, ×1.5 HP, purple eye tint.
 * Pure roll/apply logic lives here; affix gameplay is in game.ts, combat.ts, and enemy types.
 */

export type EliteAffix = 'armored' | 'swift' | 'volatile';

/** HP multiplier for elites. */
export const ELITE_HP = 1.5;
/** Swift affix move speed multiplier. */
export const SWIFT_SPEED = 1.35;
/** Armored affix damage taken multiplier; lurcher weak spots ignore it, spotters have no weak spot so less reduction overall. */
export const ARMOR_LURCHER = 0.5,
  ARMOR_SPOTTER = 0.6;
/** Volatile affix death blast radius and damage for lurchers (spotters already explode on crash — no volatile). */
export const VOLATILE_RADIUS = 4.5,
  VOLATILE_DAMAGE = 40;

const AFFIXES: Record<string, readonly EliteAffix[]> = {
  lurcher: ['armored', 'swift', 'volatile'],
  spotter: ['armored', 'swift'],
};

/** Elite spawn chance: higher under hot pressure; +5% per relay cut. */
export const eliteChance = (pressure: string, relaysCut: number): number =>
  (pressure === 'hot' ? 0.18 : pressure === 'calm' ? 0.05 : 0.1) + 0.05 * Math.max(0, relaysCut);

/** Roll once: null if not elite, else an affix. */
export const rollElite = (type: string, chance: number, rand: () => number): EliteAffix | null => {
  const affixes = AFFIXES[type];
  if (!affixes || rand() >= chance) return null;
  return affixes[Math.floor(rand() * affixes.length)] ?? null;
};

/** Affix pool for a type (harbormaster patrol elites pick from here too). */
export const affixesFor = (type: string): readonly EliteAffix[] => AFFIXES[type] ?? [];

/** Apply elite on spawn: set affix, ×1.5 HP, swift speed boost. */
export const applyElite = (
  enemy: { hp?: number; elite?: EliteAffix | null; speedMul?: number },
  affix: EliteAffix,
): void => {
  enemy.elite = affix;
  if (typeof enemy.hp === 'number') enemy.hp *= ELITE_HP;
  enemy.speedMul = affix === 'swift' ? SWIFT_SPEED : 1;
};
