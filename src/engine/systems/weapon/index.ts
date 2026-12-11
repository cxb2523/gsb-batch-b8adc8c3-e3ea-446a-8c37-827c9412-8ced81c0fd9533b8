/**
 * Weapon domain public API.
 * Player gun: create.ts · Showcase: showcase.ts · Enemy models: enemy-models.ts
 */
export { createWeapon, weaponModule } from './create';
export { showcaseWeapon } from './showcase';
export {
  createLurcher as createLurcherAi,
  lurcherStats as weaponLurcherStats,
  springDamp,
} from '../enemies/lurcher';
export {
  createSpotter as createSpotterAi,
  spotterStats as weaponSpotterStats,
} from '../enemies/spotter';
export { buildLurcher, buildSpotter, LURCHER_DIMS, SPOTTER_LAYOUT } from './enemy-models';
