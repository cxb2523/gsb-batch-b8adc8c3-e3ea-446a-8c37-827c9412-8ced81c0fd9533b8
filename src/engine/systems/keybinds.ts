/**
 * Keyboard → action map with persistence and rebinding.
 *
 * Input reads via `getActionForCode`; HUD can call `bindActionToCode`.
 */

export type InputAction =
  | 'forward'
  | 'back'
  | 'left'
  | 'right'
  | 'jump'
  | 'sprint'
  | 'crouch'
  | 'reload'
  | 'interact'
  | 'melee'
  | 'firemode'
  | 'launcher'
  | 'emp'
  | 'pause'
  | 'alt'
  | 'slot1'
  | 'slot2'
  | 'slot3'
  | 'slot4'
  | 'slot5'
  | 'lastWeapon'
  | 'weaponNext'
  | 'weaponPrev'
  | 'fire'
  | 'turnL'
  | 'turnR'
  | 'turnU'
  | 'turnD';

/** Actions shown in the rebind UI (one primary key each). */
export const REBINDABLE_ACTIONS: readonly InputAction[] = [
  'forward',
  'back',
  'left',
  'right',
  'jump',
  'sprint',
  'crouch',
  'reload',
  'interact',
  'melee',
  'firemode',
  'launcher',
  'emp',
  'pause',
] as const;

export const DEFAULT_KEY_CODE_TO_ACTION: Readonly<Record<string, InputAction>> = {
  KeyW: 'forward',
  KeyS: 'back',
  KeyA: 'left',
  KeyD: 'right',
  Space: 'jump',
  ShiftLeft: 'sprint',
  ShiftRight: 'sprint',
  KeyC: 'crouch',
  ControlLeft: 'crouch',
  ControlRight: 'crouch',
  KeyR: 'reload',
  KeyE: 'interact',
  KeyF: 'melee',
  KeyV: 'melee',
  KeyB: 'firemode',
  KeyG: 'launcher',
  KeyT: 'emp',
  Escape: 'pause',
  KeyP: 'pause',
  KeyQ: 'lastWeapon',
  Digit1: 'slot1',
  Digit2: 'slot2',
  Digit3: 'slot3',
  Digit4: 'slot4',
  Digit5: 'slot5',
  Enter: 'fire',
  NumpadEnter: 'fire',
  ArrowLeft: 'turnL',
  ArrowRight: 'turnR',
  ArrowUp: 'turnU',
  ArrowDown: 'turnD',
  KeyJ: 'turnL',
  KeyL: 'turnR',
  KeyI: 'turnU',
  KeyK: 'turnD',
};

const STORAGE_KEY = 'cordon.keybinds.v1';

let codeToAction: Record<string, string> = { ...DEFAULT_KEY_CODE_TO_ACTION };

type Listener = () => void;
const listeners = new Set<Listener>();

export const onKeybindsChange = (fn: Listener): (() => void) => {
  listeners.add(fn);
  return (): void => {
    listeners.delete(fn);
  };
};

const notify = (): void => {
  for (const fn of listeners) {
    fn();
  }
};

export const getActionForCode = (code: string): string | undefined => codeToAction[code];
/** First bound code for an action (stable display order). */
export const primaryCodeForAction = (action: string): string | null => {
  for (const [code, act] of Object.entries(codeToAction)) {
    if (act === action) {
      return code;
    }
  }
  return null;
};
/**
 * Bind `code` to `action`, clearing previous codes for that action and any
 * prior owner of `code`. Escape stays pause-only (cannot steal).
 */
export const bindActionToCode = (action: string, code: string): boolean => {
  if (!action || !code) {
    return false;
  }
  if (code === 'Escape' && action !== 'pause') {
    return false;
  }
  const next: Record<string, string> = {};
  for (const [c, a] of Object.entries(codeToAction)) {
    if (a === action || c === code) {
      continue;
    }
    next[c] = a;
  }
  next[code] = action;
  // Keep Escape → pause always available.
  if (!Object.values(next).includes('pause')) {
    next['Escape'] = 'pause';
  } else if (!next['Escape']) {
    next['Escape'] = 'pause';
  }
  codeToAction = next;
  saveKeybinds();
  notify();
  return true;
};

export const resetKeybinds = (): void => {
  codeToAction = { ...DEFAULT_KEY_CODE_TO_ACTION };
  saveKeybinds();
  notify();
};

export const saveKeybinds = (): void => {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(codeToAction));
  } catch {
    /* ignore quota / private mode */
  }
};

const KEY_CODE_PATTERN = /^[A-Za-z0-9]+$/;
const KNOWN_ACTIONS = new Set<string>(Object.values(DEFAULT_KEY_CODE_TO_ACTION));

export const loadKeybinds = (): void => {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return;
    }
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return;
    }
    const next: Record<string, string> = {};
    for (const [code, action] of Object.entries(parsed as Record<string, unknown>)) {
      // Key codes are stitched into the settings panel HTML: only KeyboardEvent.code shapes (alphanumeric) and known actions
      if (KEY_CODE_PATTERN.test(code) && typeof action === 'string' && KNOWN_ACTIONS.has(action)) {
        next[code] = action;
      }
    }
    if (Object.keys(next).length < 4) {
      return;
    }
    if (!Object.values(next).includes('pause')) {
      next['Escape'] = 'pause';
    }
    // After loading a save, fill default keys for actions added later (e.g. fire mode) if unbound and the key is free
    const bound = new Set(Object.values(next));
    for (const [code, action] of Object.entries(DEFAULT_KEY_CODE_TO_ACTION)) {
      if (!bound.has(action) && !(code in next)) {
        next[code] = action;
      }
    }
    codeToAction = next;
    notify();
  } catch {
    /* ignore corrupt storage */
  }
};

/** Human-ish label for KeyboardEvent.code. */
export const formatKeyCode = (code: string): string => {
  if (code === 'Space') {
    return 'Space';
  }
  if (code.startsWith('Key') && code.length === 4) {
    return code.slice(3);
  }
  if (code.startsWith('Digit') && code.length === 6) {
    return code.slice(5);
  }
  if (code === 'ShiftLeft' || code === 'ShiftRight') {
    return 'Shift';
  }
  if (code === 'ControlLeft' || code === 'ControlRight') {
    return 'Ctrl';
  }
  if (code === 'Escape') {
    return 'Esc';
  }
  if (code.startsWith('Arrow')) {
    return code.slice(5);
  }
  if (code === 'NumpadEnter') {
    return 'NumEnter';
  }
  return code;
};
