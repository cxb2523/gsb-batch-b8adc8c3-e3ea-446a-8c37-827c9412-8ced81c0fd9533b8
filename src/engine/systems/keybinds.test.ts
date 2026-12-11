import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  DEFAULT_KEY_CODE_TO_ACTION,
  bindActionToCode,
  formatKeyCode,
  getActionForCode,
  primaryCodeForAction,
  resetKeybinds,
} from './keybinds';

afterEach(() => {
  resetKeybinds();
  try {
    localStorage.removeItem('cordon.keybinds.v1');
  } catch {
    /* ignore */
  }
});

describe('keybinds', () => {
  it('maps default WASD, weapon slots, and formats codes', () => {
    expect(getActionForCode('KeyW')).toBe('forward');
    expect(primaryCodeForAction('jump')).toBe('Space');
    expect(formatKeyCode('KeyR')).toBe('R');
    expect(formatKeyCode('ShiftLeft')).toBe('Shift');
    expect(getActionForCode('Digit1')).toBe('slot1');
    expect(getActionForCode('Digit2')).toBe('slot2');
    expect(getActionForCode('Digit3')).toBe('slot3');
    expect(getActionForCode('Digit4')).toBe('slot4');
    expect(getActionForCode('KeyQ')).toBe('lastWeapon');
  });

  it('rebinds an action and clears the previous code', () => {
    expect(bindActionToCode('forward', 'KeyI')).toBe(true);
    expect(getActionForCode('KeyI')).toBe('forward');
    expect(getActionForCode('KeyW')).toBeUndefined();
    expect(primaryCodeForAction('forward')).toBe('KeyI');
  });

  it('refuses to steal Escape for non-pause actions', () => {
    expect(bindActionToCode('forward', 'Escape')).toBe(false);
    expect(getActionForCode('Escape')).toBe('pause');
    expect(Object.keys(DEFAULT_KEY_CODE_TO_ACTION).length).toBeGreaterThan(10);
  });
});

describe('loadKeybinds', () => {
  it('adds default keys for actions a saved map predates, without taking used keys', async () => {
    const { loadKeybinds } = await import('./keybinds');
    const store = new Map<string, string>();
    const fake = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k),
    };
    const saved = { ...DEFAULT_KEY_CODE_TO_ACTION } as Record<string, string>;
    delete saved['KeyB'];
    // Save remapped B to crouch — must not steal it back
    store.set('cordon.keybinds.v1', JSON.stringify({ ...saved, KeyB: 'crouch' }));
    vi.stubGlobal('localStorage', fake);
    loadKeybinds();
    expect(getActionForCode('KeyB')).toBe('crouch');
    expect(primaryCodeForAction('firemode')).toBe(null);

    store.set('cordon.keybinds.v1', JSON.stringify(saved));
    loadKeybinds();
    expect(getActionForCode('KeyB')).toBe('firemode');
    vi.unstubAllGlobals();
  });

  it('drops saved keys that are not key codes or name unknown actions', async () => {
    const { loadKeybinds } = await import('./keybinds');
    const store = new Map<string, string>();
    const fake = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k),
    };
    const saved = { ...DEFAULT_KEY_CODE_TO_ACTION } as Record<string, string>;
    delete saved['KeyR'];
    store.set(
      'cordon.keybinds.v1',
      JSON.stringify({ ...saved, '<img src=x onerror=alert(1)>': 'reload', F13: 'explode' }),
    );
    vi.stubGlobal('localStorage', fake);
    loadKeybinds();
    expect(getActionForCode('<img src=x onerror=alert(1)>')).toBeUndefined();
    expect(getActionForCode('F13')).toBeUndefined();
    expect(primaryCodeForAction('reload')).toBe('KeyR');
    vi.unstubAllGlobals();
  });
});
