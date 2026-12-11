/**
 * Level registry + thin loader.
 *
 * Authorship: add a `LevelDef` under `./` (see berth4.ts), register it in
 * `LEVEL_DEFS`, then boot with `?level=<id>` (default railyard), or pick it under Settings → Map.
 */

import { BERTH4_LEVEL } from './berth4';
import { OFFICE_LEVEL } from './office';
import { RAILYARD_LEVEL } from './railyard';
import type { LevelDef, LevelMissionDef } from './types';

export { BERTH4_LEVEL } from './berth4';
export { OFFICE_LEVEL } from './office';
export { RAILYARD_LEVEL } from './railyard';
export type { LevelDef, LevelMissionDef, LevelRelayDef, LevelSpawnDef } from './types';

/** Starting map: Freight Station; then the office area, and the port (Berth 4) at the end. */
export const DEFAULT_LEVEL_ID = 'railyard';

/** The order is the order of the maps in the setting, and it is also the order of the story. */
export const LEVEL_DEFS: Readonly<Record<string, LevelDef>> = {
  railyard: RAILYARD_LEVEL,
  office: OFFICE_LEVEL,
  berth4: BERTH4_LEVEL,
};

/** The map selected in settings is stored here (localStorage); `?level=` on the URL takes precedence. boot.ts Read it on boot. */
export const LEVEL_STORAGE_KEY = 'cordon.level';

export const listLevelIds = (): string[] => Object.keys(LEVEL_DEFS);

export const getLevelDef = (id: string = DEFAULT_LEVEL_ID): LevelDef => {
  const found = LEVEL_DEFS[id];
  if (found) {
    return found;
  }
  return RAILYARD_LEVEL;
};

/** Resolve from URL/search params (`?level=office`). Unknown → default. */
export const resolveLevelId = (
  params: Record<string, string | undefined> | null | undefined,
): string => {
  const raw = params?.['level'];
  if (typeof raw === 'string' && raw && Object.hasOwn(LEVEL_DEFS, raw)) {
    return raw;
  }
  return DEFAULT_LEVEL_ID;
};

export const resolveLevelDef = (
  params: Record<string, string | undefined> | null | undefined,
): LevelDef => getLevelDef(resolveLevelId(params));

/** Merge HUD timing defaults with optional level.mission overrides. */
export const mergeMissionFlow = <T extends LevelMissionDef>(
  defaults: T,
  mission: LevelMissionDef | null | undefined,
): T => {
  if (!mission) {
    return { ...defaults };
  }
  return { ...defaults, ...mission };
};
