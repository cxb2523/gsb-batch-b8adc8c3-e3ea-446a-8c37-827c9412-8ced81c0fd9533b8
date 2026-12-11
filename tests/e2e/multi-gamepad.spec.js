/**
 * Multi-gamepad consistency in a real browser (the e2e counterpart of
 * tests/input/gamepad-multi-device.test.js):
 *
 * - two identical-model pads online at slots 0 and 1; an edit on slot 0 affects
 *   only slot 0;
 * - slot 0 is then swapped (disconnect A, connect a same-model pad reported in
 *   the other browser's id form) and the newcomer answers with its own mapping.
 *
 * The page uses the standard harness (window.__bm with one action per GP code).
 * A self-contained init script installs TWO controllable fake gamepads, because
 * the shared single-pad helper drives one slot only.
 */
import { test, expect } from '@playwright/test';

const XBOX_CHROME = 'Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e Product: 0b12)';
const XBOX_FIREFOX = '045e-0b12-Xbox Wireless Controller';

const multiPadInit = (initial) => {
  const pads = initial.map((spec) => ({
    id: spec.id,
    index: spec.index,
    mapping: spec.mapping || 'standard',
    buttonCount: spec.buttonCount || 17,
    axisCount: spec.axisCount || 4,
    connected: true,
    buttons: Array.from({ length: spec.buttonCount || 17 }, () => ({ pressed: false, touched: false, value: 0 })),
    axes: new Array(spec.axisCount || 4).fill(0),
    timestamp: 0,
  }));

  function snapshot(p) {
    return {
      id: p.id, index: p.index, connected: p.connected, mapping: p.mapping,
      timestamp: p.timestamp,
      buttons: p.buttons.map((b) => ({ pressed: b.pressed, touched: b.touched, value: b.value })),
      axes: p.axes.slice(), vibrationActuator: null, hapticActuators: [],
    };
  }
  function fire(type, p) {
    const event = new Event(type);
    Object.defineProperty(event, 'gamepad', { value: snapshot(p) });
    window.dispatchEvent(event);
  }
  function byIndex(index) { return pads.find((p) => p.index === index); }

  Object.defineProperty(Navigator.prototype, 'getGamepads', {
    configurable: true,
    writable: true,
    value: function getGamepads() {
      const slots = [null, null, null, null];
      for (const p of pads) if (p.connected) slots[p.index] = snapshot(p);
      return slots;
    },
  });

  window.__bmMulti = {
    setButton(index, button, value) {
      const p = byIndex(index);
      const b = p.buttons[button];
      b.value = Number(value) || 0;
      b.pressed = b.value > 0;
      b.touched = b.pressed;
      p.timestamp = performance.now();
    },
    setAxis(index, axis, value) {
      const p = byIndex(index);
      p.axes[axis] = Math.max(-1, Math.min(1, Number(value) || 0));
      p.timestamp = performance.now();
    },
    releaseAll(index) {
      const p = byIndex(index);
      for (const b of p.buttons) { b.pressed = false; b.touched = false; b.value = 0; }
      p.axes = p.axes.map(() => 0);
    },
    disconnect(index) {
      const p = byIndex(index);
      if (!p.connected) return;
      p.connected = false;
      fire('gamepaddisconnected', p);
    },
    connect(index, overrides = {}) {
      let p = byIndex(index);
      if (!p) {
        p = { id: overrides.id || 'Fake', index, mapping: 'standard', buttonCount: 17, axisCount: 4, connected: true,
          buttons: Array.from({ length: 17 }, () => ({ pressed: false, touched: false, value: 0 })), axes: [0, 0, 0, 0], timestamp: 0 };
        pads.push(p);
      }
      if (overrides.id != null) p.id = overrides.id;
      if (overrides.buttonCount) {
        p.buttonCount = overrides.buttonCount;
        p.buttons = Array.from({ length: p.buttonCount }, (_, i) => p.buttons[i] ?? { pressed: false, touched: false, value: 0 });
      }
      p.connected = true;
      p.timestamp = performance.now();
      fire('gamepadconnected', p);
    },
    state: () => pads.map((p) => ({ index: p.index, id: p.id, connected: p.connected })),
  };
};

async function openMultiHarness(page) {
  await page.goto('/package.json');
  await page.setContent('<!doctype html><html><head><style>body{margin:0;background:#0b1020}</style></head><body></body></html>');
  await page.evaluate(async () => {
    const { createBindManager } = await import('/src/index.js');
    const bm = createBindManager({ namespace: `multi-e2e-${Math.random()}`, builtInTools: true });
    window.__bm = bm;
    window.__multiEvents = [];
    const codes = [
      ...Array.from({ length: 24 }, (_, i) => `GP_B${i}`),
      'GP_A0N', 'GP_A0P', 'GP_A1N', 'GP_A1P', 'GP_A2N', 'GP_A2P', 'GP_A3N', 'GP_A3P',
    ];
    bm.registerActions(codes.map((code) => ({ id: code, label: code, group: 'Gamepad', slots: 1, gamepadSlots: 1, defaultGamepadBindings: [code] })));
    bm.onAnyAction((e) => {
      if (e.type === 'pressed' || e.type === 'released') {
        window.__multiEvents.push(`${e.gamepadIndex}:${e.code}:${e.type}`);
      }
    });
  });
  // Let the runtime's rAF poll a couple of frames with both pads neutral.
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
}

async function pressAndCollect(page, index, action) {
  await page.evaluate(([idx]) => window.__multiEvents.length = 0, [index]);
  await action();
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  return page.evaluate(() => window.__multiEvents.slice());
}

test.describe('multi-gamepad isolation in the browser', () => {
  test.use({ viewport: { width: 1920, height: 1080 } });

  test('two same-model pads: an edit on slot 0 stays on slot 0; a slot swap starts clean', async ({ page }) => {
    test.setTimeout(45000);
    await page.addInitScript(multiPadInit, [
      { id: XBOX_CHROME, index: 0, buttonCount: 17 },
      { id: XBOX_CHROME, index: 1, buttonCount: 17 },
    ]);
    await openMultiHarness(page);

    // Edit logical GP_B0 on slot 0 to raw button 3.
    expect(await page.evaluate(() => window.__bm.setGamepadProfileMappingEntry(0, 'GP_B0', { kind: 'button', index: 3 }))).toBe(true);
    expect(await page.evaluate(() => window.__bm.getResolvedGamepadProfile(0).source)).toBe('memory-edit');
    expect(await page.evaluate(() => window.__bm.getResolvedGamepadProfile(1).source)).toBe('family');

    // Slot 0: raw 3 fires edited GP_B0 plus native GP_B3.
    let events = await pressAndCollect(page, 0, async () => {
      await page.evaluate(() => window.__bmMulti.setButton(0, 3, 1));
    });
    await page.evaluate(() => window.__bmMulti.releaseAll(0));
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(r)));
    expect(events.filter((e) => e.endsWith(':pressed')).sort())
      .toEqual(['0:GP_B0:pressed', '0:GP_B3:pressed']);

    // Slot 1 is untouched: raw 0 -> GP_B0, raw 3 -> GP_B3 only.
    events = await pressAndCollect(page, 1, async () => {
      await page.evaluate(() => window.__bmMulti.setButton(1, 0, 1));
    });
    await page.evaluate(() => window.__bmMulti.releaseAll(1));
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(r)));
    expect(events.filter((e) => e.endsWith(':pressed'))).toEqual(['1:GP_B0:pressed']);

    events = await pressAndCollect(page, 1, async () => {
      await page.evaluate(() => window.__bmMulti.setButton(1, 3, 1));
    });
    await page.evaluate(() => window.__bmMulti.releaseAll(1));
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(r)));
    expect(events.filter((e) => e.endsWith(':pressed'))).toEqual(['1:GP_B3:pressed']);

    // Sequential slot reuse: A (Chrome id, edited) disconnects; B (same model,
    // Firefox id form) connects to slot 0.
    await page.evaluate(() => window.__bmMulti.disconnect(0));
    await page.evaluate((newId) => window.__bmMulti.connect(0, { id: newId, buttonCount: 17 }), XBOX_FIREFOX);
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));

    expect(await page.evaluate(() => window.__bm.getResolvedGamepadProfile(0).family)).toBe('xbox');
    expect(await page.evaluate(() => window.__bm.getResolvedGamepadProfile(0).source)).toBe('family');
    expect(await page.evaluate(() => window.__bm.getGamepadProfileDefinition(0))).toBeNull();

    // B's raw 3 must not trigger A's edited GP_B0.
    events = await pressAndCollect(page, 0, async () => {
      await page.evaluate(() => window.__bmMulti.setButton(0, 3, 1));
    });
    await page.evaluate(() => window.__bmMulti.releaseAll(0));
    expect(events.filter((e) => e.endsWith(':pressed'))).toEqual(['0:GP_B3:pressed']);

    // B's own raw 0 still maps to GP_B0.
    events = await pressAndCollect(page, 0, async () => {
      await page.evaluate(() => window.__bmMulti.setButton(0, 0, 1));
    });
    expect(events.filter((e) => e.endsWith(':pressed'))).toEqual(['0:GP_B0:pressed']);
  });
});
