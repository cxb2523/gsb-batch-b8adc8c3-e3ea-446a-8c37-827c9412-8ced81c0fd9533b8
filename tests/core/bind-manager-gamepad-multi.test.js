/**
 * Manager-level multi-gamepad consistency: the public BindManager API exposes
 * per-index resolution, labels and edits through the fixed runtime chain, and
 * real window connect/disconnect events retire a swapped device's session.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';

import { createBindManager } from '../../src/core/bind-manager.js';

const XBOX_CHROME = 'Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e Product: 0b12)';
const XBOX_FIREFOX = '045e-0b12-Xbox Wireless Controller';
const DUALSENSE_CHROME = 'DualSense Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 0ce6)';

function fakePad(id, index, buttons = 17) {
  return {
    id, index, connected: true, mapping: 'standard',
    buttons: Array.from({ length: buttons }, () => ({ pressed: false, touched: false, value: 0 })),
    axes: [0, 0, 0, 0],
  };
}

function installSlots(slots) {
  Object.defineProperty(navigator, 'getGamepads', {
    configurable: true,
    value: () => slots.slice(),
  });
}

function fireGamepadEvent(type, gamepad) {
  const event = new Event(type);
  Object.defineProperty(event, 'gamepad', { value: gamepad });
  window.dispatchEvent(event);
}

describe('BindManager — multi-gamepad state consistency', () => {
  let manager = null;

  beforeEach(() => {
    document.body.innerHTML = '';
  });

  afterEach(() => {
    manager?.destroy();
    manager = null;
  });

  it('edits on slot 0 do not change the resolved profile or labels of same-model slot 1', () => {
    const pads = [fakePad(XBOX_CHROME, 0), fakePad(XBOX_CHROME, 1), null, null];
    installSlots(pads);
    manager = createBindManager({ namespace: `multi-mgr-${Math.random()}`, storage: { load: () => null, save() {} } });

    expect(manager.getConnectedGamepads().map((g) => g.index)).toEqual([0, 1]);
    expect(manager.getResolvedGamepadProfile(0).family).toBe('xbox');
    expect(manager.getResolvedGamepadProfile(1).family).toBe('xbox');

    expect(manager.setGamepadProfileMappingEntry(0, 'GP_B0', { kind: 'button', index: 3 })).toBe(true);

    expect(manager.getResolvedGamepadProfile(0).source).toBe('memory-edit');
    expect(manager.getResolvedGamepadProfile(1).source).toBe('family');
    expect(manager.getGamepadLabel('GP_B0', 0)).toBe('A');
    expect(manager.getGamepadLabel('GP_B0', 1)).toBe('A');
    // The edited device exports its own full definition; the sibling has none.
    expect(manager.getGamepadProfileDefinition(0)?.mapping.GP_B0).toMatchObject({ kind: 'button', index: 3 });
    expect(manager.getGamepadProfileDefinition(1)).toBeNull();

    expect(manager.resetGamepadProfileMapping(0)).toBe(true);
    expect(manager.getResolvedGamepadProfile(0).source).toBe('family');
    expect(manager.resetGamepadProfileMapping(0)).toBe(false);
  });

  it('a connect/disconnect slot swap to another same-model id form starts the new device clean', () => {
    const padA = fakePad(XBOX_CHROME, 0);
    const padB = fakePad(XBOX_FIREFOX, 0);
    const slots = [padA, null, null, null];
    installSlots(slots);
    manager = createBindManager({ namespace: `multi-swap-${Math.random()}`, storage: { load: () => null, save() {} } });

    expect(manager.setGamepadProfileMappingEntry(0, 'GP_B0', { kind: 'button', index: 3 })).toBe(true);
    expect(manager.getResolvedGamepadProfile(0).source).toBe('memory-edit');

    fireGamepadEvent('gamepaddisconnected', padA);
    slots[0] = padB;
    fireGamepadEvent('gamepadconnected', padB);

    expect(manager.getResolvedGamepadProfile(0).family).toBe('xbox');
    expect(manager.getResolvedGamepadProfile(0).source).toBe('family');
    expect(manager.getGamepadLabel('GP_B0', 0)).toBe('A');
    expect(manager.getGamepadProfileDefinition(0)).toBeNull();
  });

  it('switching the model of one connected pad updates labels for that same resolution', () => {
    installSlots([fakePad(DUALSENSE_CHROME, 0, 18), null, null, null]);
    manager = createBindManager({ namespace: `multi-model-${Math.random()}`, storage: { load: () => null, save() {} } });

    expect(manager.getResolvedGamepadProfile(0).family).toBe('dualsense');
    expect(manager.getGamepadLabel('GP_B0', 0)).toBe('Cross');

    expect(manager.setGamepadProfileOverride(0, { type: 'family', family: 'xbox' })).toBe(true);
    expect(manager.getResolvedGamepadProfile(0).family).toBe('xbox');
    expect(manager.getResolvedGamepadProfile(0).source).toBe('manual');
    expect(manager.getGamepadLabel('GP_B0', 0)).toBe('A');

    expect(manager.clearGamepadProfileOverride(0)).toBe(true);
    expect(manager.getResolvedGamepadProfile(0).family).toBe('dualsense');
    expect(manager.getGamepadLabel('GP_B0', 0)).toBe('Cross');
  });
});
