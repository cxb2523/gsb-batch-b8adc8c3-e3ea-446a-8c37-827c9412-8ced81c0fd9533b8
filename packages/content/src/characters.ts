// Roster registry: one place a new character joins to become selectable
// everywhere else (character-select UI, local match bot-fill, online
// join protocol). Adding a character means adding an entry here -- no
// other package should hardcode the roster list.
import type { CharacterData } from '@bash-fighter/sim';
import { PLACEHOLDER_CHARACTER } from './characters/placeholder/data.ts';
import { BALLAST_CHARACTER } from './characters/ballast/data.ts';
import { VOLTLING_CHARACTER } from './characters/voltling/data.ts';
import { REED_CHARACTER } from './characters/reed/data.ts';
import { WISP_CHARACTER } from './characters/wisp/data.ts';
import { ZEPHYR_CHARACTER } from './characters/zephyr/data.ts';
import { ANCHOR_CHARACTER } from './characters/anchor/data.ts';
import { SCRAPPER_CHARACTER } from './characters/scrapper/data.ts';
import { LANCER_CHARACTER } from './characters/lancer/data.ts';

export interface CharacterEntry {
  /** Stable wire/storage identifier -- never the display name, so
   *  renaming a character in the UI later doesn't break saved
   *  selections or the network protocol. */
  id: string;
  character: CharacterData;
}

export const DEFAULT_CHARACTER_ID = 'placeholder';

/** Lancer (#91) is parked off the roster after its 2026-12-09 readout crossed
 *  the revert line (m2/m1 1/15). Flip to true to bring it back for a re-test;
 *  it then shows in character select and in bot draws. */
export const LANCER_IN_ROSTER = false;

const LANCER_ENTRY: CharacterEntry = { id: 'lancer', character: LANCER_CHARACTER };

/** The full roster, in select-screen display order. */
export const ALL_CHARACTERS: readonly CharacterEntry[] = [
  { id: 'placeholder', character: PLACEHOLDER_CHARACTER },
  { id: 'ballast', character: BALLAST_CHARACTER },
  { id: 'voltling', character: VOLTLING_CHARACTER },
  { id: 'reed', character: REED_CHARACTER },
  { id: 'wisp', character: WISP_CHARACTER },
  { id: 'zephyr', character: ZEPHYR_CHARACTER },
  { id: 'anchor', character: ANCHOR_CHARACTER },
  { id: 'scrapper', character: SCRAPPER_CHARACTER },
  ...(LANCER_IN_ROSTER ? [LANCER_ENTRY] : []),
];

/** Resolves a wire-supplied character id to its CharacterData, falling
 *  back to the default (placeholder) for anything absent, unknown, or
 *  sent by a client that predates character selection -- this is the
 *  backward-compatibility path the protocol doc promises. */
export function resolveCharacterId(id: string | null | undefined): CharacterData {
  const found = ALL_CHARACTERS.find((c) => c.id === id);
  return found ? found.character : PLACEHOLDER_CHARACTER;
}

/** True if `id` is a known roster entry -- used to sanitise client-supplied
 *  ids before they reach resolveCharacterId's silent fallback, so callers
 *  that care can distinguish "known" from "defaulted". */
export function isKnownCharacterId(id: string | null | undefined): boolean {
  return typeof id === 'string' && ALL_CHARACTERS.some((c) => c.id === id);
}
