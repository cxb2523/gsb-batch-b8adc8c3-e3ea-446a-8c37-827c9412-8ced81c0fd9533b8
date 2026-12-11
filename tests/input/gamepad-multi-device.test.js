/**
 * Multi-gamepad state isolation (the multi-pad follow-up to the per-model
 * identity design):
 *
 * - A1: two SAME-model pads occupy one slot sequentially; the later device
 *   (reported under a different raw id form of the same vendor/product) must
 *   resolve and map by its own data — A's edit never reaches B, whether the
 *   swap is signalled by connect/disconnect events or only by polling frames.
 * - A2: two identical same-model pads online at slots 0 and 1; an edit on slot 0
 *   affects only slot 0.
 * - A3: switching the model makes labels and physical-button dispatch come from
 *   the same resolution (exact -> manual family -> clear).
 * - A5: suppress / disconnect / capture cancel leave no stuck code or analog.
 * - A6: a different-model replacement in a slot drops the old edit and cache.
 * - A7: dozens of hot-swap rounds keep the slot-keyed maps bounded.
 *
 * The single-pad reconnect contract from gamepad-runtime.test.js (A5 there:
 * the SAME pad, same index + raw id, reconnects and keeps its edit) is preserved
 * by the `same-key reconnect keeps the edit` test below.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { GamepadRuntime } from '../../src/input/gamepad-runtime.js';
import { ActionRegistry } from '../../src/core/action-registry.js';
import { BindingStore } from '../../src/core/binding-store.js';

const XBOX_CHROME = 'Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e Product: 0b12)';
const XBOX_FIREFOX = '045e-0b12-Xbox Wireless Controller';
const DUALSENSE_CHROME = 'DualSense Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 0ce6)';
const DUALSENSE_RAW = '054c-0ce6-DualSense Wireless Controller';

const GP_CODES = [
  ...Array.from({ length: 17 }, (_, i) => `GP_B${i}`),
  'GP_A0N', 'GP_A0P', 'GP_A1N', 'GP_A1P',
  'GP_A2N', 'GP_A2P', 'GP_A3N', 'GP_A3P',
];

function makePad(spec = {}) {
  const {
    id = XBOX_CHROME,
    index = 0,
    buttons = 17,
    axes = 4,
    mapping = 'standard',
    pressed = [],
    axisValues = null,
  } = spec;
  return {
    id,
    index,
    connected: true,
    mapping,
    buttons: Array.from({ length: buttons }, (_, i) => ({
      pressed: pressed.includes(i),
      touched: pressed.includes(i),
      value: pressed.includes(i) ? 1 : 0,
    })),
    axes: Array.from({ length: axes }, (_, i) => (axisValues ?? new Array(axes).fill(0))[i] ?? 0),
  };
}

function setup(pads = []) {
  const registry = new ActionRegistry();
  const store = new BindingStore(registry);
  for (const code of GP_CODES) registry.register({ id: code, label: code, slots: 1, gamepadSlots: 1 });
  store.init({});
  for (const action of registry.getAll()) store.initAction(action);
  for (const code of GP_CODES) store.set(code, 0, code, 'gamepad');

  const runtime = new GamepadRuntime(store, registry);
  /** @type {string[]} */
  const events = [];
  runtime.onAnyAction((e) => {
    if (e.type === 'pressed') events.push(`${e.gamepadIndex}:${e.code}`);
  });

  const slots = [null, null, null, null];
  for (const pad of pads) slots[pad.index] = pad;
  Object.defineProperty(navigator, 'getGamepads', {
    configurable: true,
    value: () => slots.slice(),
  });

  /**
   * Run neutral -> one input frame -> neutral for `spec` and return the pressed
   * events emitted on the middle frame.
   */
  const tap = (spec, input = {}) => {
    runtime._processGamepad(makePad(spec));
    const start = events.length;
    runtime._processGamepad(makePad({ ...spec, ...input }));
    const out = events.slice(start);
    runtime._processGamepad(makePad(spec));
    return out;
  };

  return { runtime, events, slots, tap };
}

beforeEach(() => {
  document.body.innerHTML = '';
});

describe('A1 — sequential same-model pads in one slot', () => {
  it('event-driven swap to a same-model pad with a different raw id: A edit does not follow B', () => {
    const padA = makePad({ id: XBOX_CHROME, index: 0 });
    const padB = makePad({ id: XBOX_FIREFOX, index: 0 });
    const { runtime, slots, tap } = setup([padA]);

    runtime._processGamepad(makePad({ id: XBOX_CHROME, index: 0 }));
    expect(runtime.setProfileMappingEntry(0, 'GP_B0', { kind: 'button', index: 3 })).toBe(true);
    // A's own edited behaviour: raw 3 drives logical GP_B0 (plus native GP_B3).
    expect(tap({ id: XBOX_CHROME, index: 0 }, { pressed: [3] }))
      .toEqual(['0:GP_B0', '0:GP_B3']);

    // A disconnects, B (same vendor/product model, Firefox id form) takes slot 0.
    runtime._handleDisconnect({ gamepad: padA });
    slots[0] = padB;
    runtime._handleConnect({ gamepad: padB });

    expect(runtime.getResolvedProfile(0).source).toBe('family');
    expect(runtime.getResolvedProfile(0).family).toBe('xbox');
    expect(runtime.getProfileDefinition(0)).toBeNull();
    // The old device's edit was retired with its session.
    expect(runtime._profileDefinitionOverrides.size).toBe(0);

    // B answers with its OWN standard layout: raw 0 -> GP_B0, raw 3 -> GP_B3 only.
    expect(tap({ id: XBOX_FIREFOX, index: 0 }, { pressed: [0] })).toEqual(['0:GP_B0']);
    expect(tap({ id: XBOX_FIREFOX, index: 0 }, { pressed: [3] })).toEqual(['0:GP_B3']);
    // A's edited mapping (GP_B0 on raw 3) must not produce GP_B0 for B on raw 3.
    expect(tap({ id: XBOX_FIREFOX, index: 0 }, { pressed: [3] })).toEqual(['0:GP_B3']);
  });

  it('polling-only slot replacement (no events) retires the previous device edit on the first new frame', () => {
    const padA = makePad({ id: XBOX_CHROME, index: 0 });
    const padB = makePad({ id: XBOX_FIREFOX, index: 0 });
    const { runtime, slots, tap } = setup([padA]);

    runtime._processGamepad(makePad({ id: XBOX_CHROME, index: 0 }));
    runtime.setProfileMappingEntry(0, 'GP_B0', { kind: 'button', index: 3 });
    expect(runtime._profileDefinitionOverrides.size).toBe(1);

    // The navigator stub silently swaps the occupant; the next poll detects it.
    slots[0] = padB;
    runtime._processGamepad(makePad({ id: XBOX_FIREFOX, index: 0 }));

    expect(runtime._profileDefinitionOverrides.size).toBe(0);
    expect(runtime.getResolvedProfile(0).family).toBe('xbox');
    expect(tap({ id: XBOX_FIREFOX, index: 0 }, { pressed: [0] })).toEqual(['0:GP_B0']);
    expect(tap({ id: XBOX_FIREFOX, index: 0 }, { pressed: [3] })).toEqual(['0:GP_B3']);
  });

  it('the SAME pad (same index and raw id) reconnecting keeps its edit (A5 contract)', () => {
    const pad = makePad({ id: XBOX_CHROME, index: 0 });
    const { runtime, tap } = setup([pad]);

    runtime._processGamepad(makePad({ id: XBOX_CHROME, index: 0 }));
    runtime.setProfileMappingEntry(0, 'GP_B0', { kind: 'button', index: 3 });

    runtime._handleDisconnect({ gamepad: makePad({ id: XBOX_CHROME, index: 0 }) });
    runtime._handleConnect({ gamepad: makePad({ id: XBOX_CHROME, index: 0 }) });

    expect(runtime.getResolvedProfile(0).source).toBe('memory-edit');
    expect(tap({ id: XBOX_CHROME, index: 0 }, { pressed: [3] }))
      .toEqual(['0:GP_B0', '0:GP_B3']);
  });
});

describe('A2 — two identical same-model pads online at once', () => {
  it('an edit on slot 0 never reaches slot 1, and edits stay per slot', () => {
    const pad0 = makePad({ id: XBOX_CHROME, index: 0 });
    const pad1 = makePad({ id: XBOX_CHROME, index: 1 });
    const { runtime, tap } = setup([pad0, pad1]);

    runtime._processGamepad(makePad({ id: XBOX_CHROME, index: 0 }));
    runtime._processGamepad(makePad({ id: XBOX_CHROME, index: 1 }));

    expect(runtime.getResolvedProfile(0).source).toBe('family');
    expect(runtime.getResolvedProfile(1).source).toBe('family');
    expect(runtime.setProfileMappingEntry(0, 'GP_B0', { kind: 'button', index: 3 })).toBe(true);

    expect(runtime.getResolvedProfile(0).source).toBe('memory-edit');
    expect(runtime.getResolvedProfile(1).source).toBe('family');

    // Slot 0 follows its edit: raw 3 -> GP_B0 (+ native GP_B3); raw 0 is unmapped
    // for GP_B0 now.
    expect(tap({ id: XBOX_CHROME, index: 0 }, { pressed: [3] }))
      .toEqual(['0:GP_B0', '0:GP_B3']);
    expect(tap({ id: XBOX_CHROME, index: 0 }, { pressed: [0] })).toEqual([]);

    // Slot 1 keeps the original identity mapping.
    expect(tap({ id: XBOX_CHROME, index: 1 }, { pressed: [0] })).toEqual(['1:GP_B0']);
    expect(tap({ id: XBOX_CHROME, index: 1 }, { pressed: [3] })).toEqual(['1:GP_B3']);

    // Editing slot 1 too does not change slot 0.
    expect(runtime.setProfileMappingEntry(1, 'GP_B1', { kind: 'button', index: 4 })).toBe(true);
    expect(runtime.getResolvedProfile(0).source).toBe('memory-edit');
    expect(runtime.getResolvedProfile(1).source).toBe('memory-edit');
    expect(tap({ id: XBOX_CHROME, index: 1 }, { pressed: [4] }))
      .toEqual(['1:GP_B1', '1:GP_B4']);
    expect(tap({ id: XBOX_CHROME, index: 0 }, { pressed: [3] }))
      .toEqual(['0:GP_B0', '0:GP_B3']);

    // reset only the selected device.
    expect(runtime.resetProfileMapping(0)).toBe(true);
    expect(runtime.getResolvedProfile(0).source).toBe('family');
    expect(runtime.getResolvedProfile(1).source).toBe('memory-edit');
    expect(tap({ id: XBOX_CHROME, index: 0 }, { pressed: [0] })).toEqual(['0:GP_B0']);
  });
});

describe('A3 — model switch keeps labels and responses on one resolution', () => {
  it('family override: label and the raw button behind GP_B0 switch together', () => {
    const spec = { id: XBOX_CHROME, index: 0 };
    const { runtime, tap } = setup([makePad(spec)]);
    runtime._processGamepad(makePad(spec));

    expect(runtime.getActiveProfile(0)).toBe('xbox');
    expect(runtime.getLabelForCode('GP_B0', 0)).toBe('A');
    expect(runtime.getLabelForCode('GP_B9', 0)).toBe('Menu');

    expect(runtime.setProfileOverride(0, { type: 'family', family: 'dualsense' })).toBe(true);
    expect(runtime.getResolvedProfile(0).source).toBe('manual');
    expect(runtime.getActiveProfile(0)).toBe('dualsense');
    expect(runtime.getLabelForCode('GP_B0', 0)).toBe('Cross');
    expect(runtime.getLabelForCode('GP_B9', 0)).toBe('Options');

    // A family override has no definition: the standard identity layout decides
    // dispatch, so raw button 0 is still GP_B0 — labels and mapping agree.
    expect(tap(spec, { pressed: [0] })).toEqual(['0:GP_B0']);
  });

  it('exact profile -> family override -> clear: GP_B0 moves with the resolution', () => {
    const dsSpec = { id: DUALSENSE_RAW, index: 0, mapping: '', buttons: 14, axes: 12 };
    const { runtime, tap } = setup([makePad({ ...dsSpec })]);
    const axes12 = new Array(12).fill(0);
    runtime._processGamepad(makePad({ ...dsSpec, axisValues: axes12 }));

    expect(runtime.getResolvedProfile(0).source).toBe('exact');
    expect(runtime.getLabelForCode('GP_B0', 0)).toBe('Cross');
    // The shipped 054c-0ce6 exact profile maps logical GP_B0 to raw button 1.
    expect(tap(dsSpec, { pressed: [1], axisValues: axes12 })).toEqual(['0:GP_B0']);

    runtime.setProfileOverride(0, { type: 'family', family: 'xbox' });
    expect(runtime.getLabelForCode('GP_B0', 0)).toBe('A');
    // The family resolution is the identity layout: raw 0 -> GP_B0, raw 1 -> GP_B1.
    expect(tap(dsSpec, { pressed: [0], axisValues: axes12 })).toEqual(['0:GP_B0']);
    expect(tap(dsSpec, { pressed: [1], axisValues: axes12 })).toEqual(['0:GP_B1']);

    runtime.clearProfileOverride(0);
    expect(runtime.getResolvedProfile(0).source).toBe('exact');
    expect(runtime.getLabelForCode('GP_B0', 0)).toBe('Cross');
    expect(tap(dsSpec, { pressed: [1], axisValues: axes12 })).toEqual(['0:GP_B0']);
  });

  it('a model switch on slot 0 refreshes the cached resolution of a same-model sibling slot', () => {
    const pad0 = makePad({ id: XBOX_CHROME, index: 0 });
    const pad1 = makePad({ id: XBOX_CHROME, index: 1 });
    const { runtime } = setup([pad0, pad1]);
    runtime._processGamepad(makePad({ id: XBOX_CHROME, index: 0 }));
    runtime._processGamepad(makePad({ id: XBOX_CHROME, index: 1 }));
    expect(runtime.getResolvedProfile(1).family).toBe('xbox');

    runtime.setProfileOverride(0, { type: 'family', family: 'dualsense' });
    // The override is model-scoped by design; every slot of that model must see
    // the new resolution instead of a stale per-index cache.
    expect(runtime.getResolvedProfile(0).family).toBe('dualsense');
    expect(runtime.getResolvedProfile(1).family).toBe('dualsense');
    expect(runtime.getLabelForCode('GP_B0', 1)).toBe('Cross');
  });
});

describe('A5 — closing paths release inputs exactly once', () => {
  function analogSetup() {
    const registry = new ActionRegistry();
    const store = new BindingStore(registry);
    registry.register({ id: 'jump', label: 'Jump', slots: 1, gamepadSlots: 1 });
    registry.register({ id: 'move', label: 'Move', slots: 1, gamepadSlots: 1, analog: true });
    store.init({});
    for (const action of registry.getAll()) store.initAction(action);
    store.set('jump', 0, 'GP_B0', 'gamepad');
    store.set('move', 0, 'GP_A0N', 'gamepad');
    const runtime = new GamepadRuntime(store, registry, { deadband: 0.12, analogThreshold: 0.5 });
    /** @type {string[]} */
    const log = [];
    runtime.onAnyAction((e) => log.push(`${e.actionId}:${e.type}:${e.value ?? ''}`));
    return { runtime, log };
  }

  it('suppress releases a held button and zeroes the analog axis once', () => {
    const { runtime, log } = analogSetup();
    runtime._processGamepad(makePad({ pressed: [0], axisValues: [-0.9, 0, 0, 0] }));
    log.length = 0;

    runtime.setGameplaySuppressed(true);
    expect(log.filter((l) => l === 'jump:released:0')).toHaveLength(1);
    expect(log.filter((l) => l === 'move:released:0')).toHaveLength(1);
    expect(log.filter((l) => l === 'move:analog:0')).toHaveLength(1);

    // Held frames while suppressed add no further release or zero.
    runtime._processGamepad(makePad({ pressed: [0], axisValues: [-0.9, 0, 0, 0] }));
    expect(log.filter((l) => l === 'jump:released:0')).toHaveLength(1);
    expect(log.filter((l) => l === 'move:analog:0')).toHaveLength(1);

    // Resume: the still-held inputs stay silent until released and pressed anew.
    runtime.setGameplaySuppressed(false);
    runtime._processGamepad(makePad({ pressed: [0], axisValues: [-0.9, 0, 0, 0] }));
    expect(log.some((l) => l === 'jump:pressed:1')).toBe(false);
    runtime._processGamepad(makePad({}));
    runtime._processGamepad(makePad({ pressed: [0], axisValues: [-0.9, 0, 0, 0] }));
    expect(log.some((l) => l === 'jump:pressed:1')).toBe(true);
  });

  it('disconnect releases the pad once and clears its pressed state', () => {
    const { runtime, log } = analogSetup();
    runtime._processGamepad(makePad({ pressed: [0], axisValues: [-0.9, 0, 0, 0] }));
    log.length = 0;

    runtime._handleDisconnect({ gamepad: makePad({ index: 0 }) });
    expect(log.filter((l) => l === 'jump:released:0')).toHaveLength(1);
    expect(log.filter((l) => l === 'move:released:0')).toHaveLength(1);
    expect(log.filter((l) => l === 'move:analog:0')).toHaveLength(1);
    expect(runtime.isPressed('GP_B0')).toBe(false);
    expect(runtime.isPressed('GP_A0N')).toBe(false);

    // A neutral frame for the slot (e.g. a probe) emits nothing after teardown.
    runtime._processGamepad(makePad({}));
    expect(log.filter((l) => l.startsWith('jump:') || l.startsWith('move:'))).toHaveLength(3);
  });

  it('cancelCapture calls back with null and normal input works afterwards; disconnect during capture cancels too', () => {
    const { runtime } = analogSetup();
    let captured = 'pending';
    runtime.startCapture((code) => { captured = code; });
    runtime.cancelCapture();
    expect(captured).toBeNull();

    const events = [];
    runtime.onAction('jump', (e) => events.push(e.type));
    runtime._processGamepad(makePad({}));
    runtime._processGamepad(makePad({ pressed: [0] }));
    expect(events).toContain('pressed');

    // Capture started again and the pad disconnects before any input: null callback.
    let captured2 = 'pending';
    runtime.startCapture((code) => { captured2 = code; });
    runtime._handleDisconnect({ gamepad: makePad({ index: 0 }) });
    expect(captured2).toBeNull();
  });

  it('suppress releases both pads', () => {
    const registry = new ActionRegistry();
    const store = new BindingStore(registry);
    registry.register({ id: 'p0', label: 'P0', slots: 1, gamepadSlots: 1 });
    registry.register({ id: 'p1', label: 'P1', slots: 1, gamepadSlots: 1, playerIndex: 1 });
    store.init({});
    for (const action of registry.getAll()) store.initAction(action);
    store.set('p0', 0, 'GP_B0', 'gamepad');
    store.set('p1', 0, 'GP_B0', 'gamepad');
    const runtime = new GamepadRuntime(store, registry);
    const log = [];
    runtime.onAnyAction((e) => log.push(`${e.gamepadIndex}:${e.actionId}:${e.type}`));

    runtime._processGamepad(makePad({ index: 0, pressed: [0] }));
    runtime._processGamepad(makePad({ index: 1, pressed: [0] }));
    log.length = 0;

    runtime.setGameplaySuppressed(true);
    expect(log).toContain('0:p0:released');
    expect(log).toContain('1:p1:released');
  });

  it('disconnecting slot 1 releases only slot 1 and leaves slot 0 pressed', () => {
    const registry = new ActionRegistry();
    const store = new BindingStore(registry);
    registry.register({ id: 'p0', label: 'P0', slots: 1, gamepadSlots: 1 });
    registry.register({ id: 'p1', label: 'P1', slots: 1, gamepadSlots: 1, playerIndex: 1 });
    store.init({});
    for (const action of registry.getAll()) store.initAction(action);
    store.set('p0', 0, 'GP_B0', 'gamepad');
    store.set('p1', 0, 'GP_B0', 'gamepad');
    const runtime = new GamepadRuntime(store, registry);
    const log = [];
    runtime.onAnyAction((e) => log.push(`${e.gamepadIndex}:${e.actionId}:${e.type}`));

    runtime._processGamepad(makePad({ index: 0, pressed: [0] }));
    runtime._processGamepad(makePad({ index: 1, pressed: [0] }));
    log.length = 0;

    runtime._handleDisconnect({ gamepad: makePad({ index: 1 }) });
    // Every release event belongs to slot 1 (global actions hear it too); slot 0
    // keeps its held state and emits nothing.
    expect(log.length).toBeGreaterThan(0);
    expect(log.every((line) => line.startsWith('1:'))).toBe(true);
    expect(log).toContain('1:p1:released');
    expect(log).toContain('1:p0:released');
    expect(runtime.isPressed('GP_B0', 0)).toBe(true);
    expect(runtime.isPressed('GP_B0', 1)).toBe(false);
  });
});

describe('A6 — different-model replacement drops the old edit and cache', () => {
  it('Xbox-edited slot 0 replaced by a DualSense resolves and labels as DualSense', () => {
    const padA = makePad({ id: XBOX_CHROME, index: 0, buttons: 17 });
    const padB = makePad({ id: DUALSENSE_CHROME, index: 0, buttons: 18 });
    const { runtime, slots, tap } = setup([padA]);

    runtime._processGamepad(makePad({ id: XBOX_CHROME, index: 0, buttons: 17 }));
    runtime.setProfileMappingEntry(0, 'GP_B0', { kind: 'button', index: 3 });

    slots[0] = padB;
    runtime._processGamepad(makePad({ id: DUALSENSE_CHROME, index: 0, buttons: 18 }));

    expect(runtime.getResolvedProfile(0).family).toBe('dualsense');
    expect(runtime.getResolvedProfile(0).source).toBe('family');
    expect(runtime.getLabelForCode('GP_B0', 0)).toBe('Cross');
    expect(runtime._profileDefinitionOverrides.size).toBe(0);
    expect(runtime._resolvedProfileByGamepadIndex.get(0)?.deviceKey)
      .toBe(`0:${DUALSENSE_CHROME}`);

    expect(tap({ id: DUALSENSE_CHROME, index: 0, buttons: 18 }, { pressed: [0] }))
      .toEqual(['0:GP_B0']);
  });
});

describe('A7 — hot-swap rounds and steady frames stay bounded and allocation-free', () => {
  it('50 alternations keep slot maps at one entry and resolve the current pad', () => {
    const { runtime, slots } = setup([]);
    const padA = makePad({ id: XBOX_CHROME, index: 0, buttons: 17 });
    const padB = makePad({ id: DUALSENSE_CHROME, index: 0, buttons: 18 });

    for (let round = 0; round < 50; round += 1) {
      slots[0] = padA;
      runtime._processGamepad(makePad({ id: XBOX_CHROME, index: 0, buttons: 17 }));
      if (round % 2 === 0) {
        runtime.setProfileMappingEntry(0, 'GP_B0', { kind: 'button', index: 3 });
      }
      slots[0] = padB;
      runtime._processGamepad(makePad({ id: DUALSENSE_CHROME, index: 0, buttons: 18 }));
      expect(runtime.getResolvedProfile(0).family).toBe('dualsense');
    }

    expect(runtime._resolvedProfileByGamepadIndex.size).toBe(1);
    expect(runtime._processedDeviceKeyByIndex.size).toBe(1);
    expect(runtime._profileDefinitionOverrides.size).toBe(0);
  });

  it('steady frames with an edited mapping perform no JSON serialisation', () => {
    const { runtime } = setup([makePad({ id: XBOX_CHROME, index: 0 })]);
    runtime._processGamepad(makePad({ id: XBOX_CHROME, index: 0 }));
    runtime.setProfileMappingEntry(0, 'GP_B0', { kind: 'button', index: 3 });
    // Warm the rebuilt resolution + compiled mapping.
    runtime._processGamepad(makePad({ id: XBOX_CHROME, index: 0, pressed: [3] }));
    runtime._processGamepad(makePad({ id: XBOX_CHROME, index: 0 }));

    const stringify = vi.spyOn(JSON, 'stringify');
    const parse = vi.spyOn(JSON, 'parse');
    for (let i = 0; i < 300; i += 1) {
      runtime._processGamepad(makePad({ id: XBOX_CHROME, index: 0, pressed: [3] }));
    }
    expect(stringify).not.toHaveBeenCalled();
    expect(parse).not.toHaveBeenCalled();
    stringify.mockRestore();
    parse.mockRestore();
  });
});
