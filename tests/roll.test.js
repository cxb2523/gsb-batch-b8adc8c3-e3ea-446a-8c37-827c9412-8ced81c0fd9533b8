import { expect, test } from 'vitest';
import { FINISHES, ROLLED, ROLLED_WILD, ROLL_MOST, roll, rollView } from '../src/roll.js';
import { OBJECTS, PRESET_COLOURS, SETTINGS, UNLISTED, defaults, fitted } from '../src/settings.js';
import { SLOTS } from '../src/looks/index.js';
import { findPalette } from '../src/palettes.js';

const byName = Object.fromEntries(SETTINGS.map((s) => [s.name, s]));

// A repeatable stand-in for Math.random (mulberry32).
function seeded(seed) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// A look put together, passing over the rolls that are a preset as it is.
const together = (random, ...rest) => {
  let look = roll(random, ...rest);
  while (look.whole) look = roll(random, ...rest);
  return look;
};

const many = (count, seed = 1) => {
  const random = seeded(seed);
  return Array.from({ length: count }, () => together(random));
};

test('a roll sets the look and the colours, and nothing else', () => {
  expect(ROLLED).toEqual(['preset', 'scene', 'shape', 'line', 'tint', 'backdrop', 'filter', 'filter2', 'palette', 'colours', 'peak', 'speed', 'rows', ...OBJECTS]);
  for (const look of many(200)) expect(Object.keys(look)).toEqual(ROLLED);
  // Of the sliders only the three main ones move: none of those under `more`, and how the
  // ridge answers the music above all.
  for (const s of SETTINGS) if (s.group === 'more') expect(ROLLED, s.name).not.toContain(s.name);
  for (const name of ['gamma', 'floorCut', 'gain', 'attack', 'decay']) expect(ROLLED).not.toContain(name);
  expect(ROLLED).not.toContain('flow');
  expect(ROLLED[0]).toBe('preset');
  expect(ROLLED.indexOf('palette')).toBeLessThan(ROLLED.indexOf('colours'));
});

test('every value rolled is one the options offer', () => {
  for (const look of many(500)) {
    for (const name of ['shape', 'line', 'tint', 'backdrop', 'filter', 'filter2', 'palette']) {
      expect(byName[name].choices, `${name} ${look[name]}`).toContain(look[name]);
    }
    expect(findPalette(look.palette).gradients.map((g) => g.name)).toContain(look.colours);
  }
});

test('entries that belong to one preset are never rolled', () => {
  for (const look of many(2000)) {
    expect(['spreadsheet', 'channels']).not.toContain(look.backdrop);
    expect(look.shape).not.toBe('traces');
    for (const filter of ['plotarea', 'teletext']) {
      expect(look.filter).not.toBe(filter);
      expect(look.filter2).not.toBe(filter);
    }
  }
});

test('a second filter is a light one, and only over a first', () => {
  const looks = many(2000);
  for (const look of looks) {
    if (look.filter2 === 'none') continue;
    expect(['glowup', 'vignette', 'fringe', 'telly', 'tiltshift', 'solarise', 'spot']).toContain(look.filter2);
    expect(look.filter).not.toBe('none');
    expect(look.filter2).not.toBe(look.filter);
  }
  const share = looks.filter((look) => look.filter2 !== 'none').length / looks.length;
  expect(share).toBeGreaterThan(0.05);
  expect(share).toBeLessThan(0.25);
});

test('two rolls in three take a usual shape, which makes every shape about as likely', () => {
  const usual = ['barrel', 'canyon', 'flat', 'galaxy', 'hallway', 'joyride', 'puddle', 'radar', 'rollup', 'sandwich', 'smallworld', 'twirl', 'vinyl', 'wormhole'];
  // Both kinds are there to roll from, and every usual shape is a real one.
  for (const name of usual) expect(byName.shape.choices, name).toContain(name);
  // The polygraph's own shape is never rolled.
  const rolled = byName.shape.choices.filter((name) => name !== 'traces');
  const strange = rolled.filter((name) => !usual.includes(name));
  expect(strange.length).toBeGreaterThan(0);
  // A scene takes the shapes it lists, so the shares hold for the rolls with none.
  const looks = many(10000).filter((look) => look.scene === 'none');
  const share = (names) => looks.filter((look) => names.includes(look.shape)).length / looks.length;
  expect(share(usual)).toBeGreaterThan(0.63);
  expect(share(usual)).toBeLessThan(0.71);
  // Within its kind no shape is favoured: the flat one is one usual shape among the rest.
  for (const [names, all] of [[usual, 0.67], [strange, 0.33]]) {
    for (const name of names) {
      expect(share([name]), name).toBeGreaterThan(all / names.length - 0.012);
      expect(share([name]), name).toBeLessThan(all / names.length + 0.012);
    }
  }
  // No shape comes up much more often than any other.
  expect(share(['traces'])).toBe(0);
  const shares = rolled.map((name) => share([name]));
  expect(Math.max(...shares) / Math.min(...shares)).toBeLessThan(1.6);
});

test('about half the rolls go unfiltered, and fewer keep a plain backdrop or tint', () => {
  const looks = many(4000);
  const share = (name, value) => looks.filter((look) => look[name] === value).length / looks.length;
  expect(share('filter', 'none')).toBeGreaterThan(0.4);
  expect(share('filter', 'none')).toBeLessThan(0.6);
  expect(share('backdrop', 'plain')).toBeGreaterThan(0.3);
  expect(share('backdrop', 'plain')).toBeLessThan(0.5);
  // A quarter leave the palette untinted.
  expect(share('tint', 'none')).toBeGreaterThan(0.18);
  expect(share('tint', 'none')).toBeLessThan(0.32);
});

test('every entry that is not kept out turns up', () => {
  const looks = many(6000);
  for (const name of ['shape', 'line', 'tint', 'backdrop', 'filter']) {
    const seen = new Set(looks.map((look) => look[name]));
    const out = { shape: ['traces'], backdrop: ['spreadsheet', 'channels'], filter: ['plotarea', 'teletext'] }[name] ?? [];
    const kept = byName[name].choices.filter((choice) => !out.includes(choice));
    expect([...seen].sort(), name).toEqual([...kept].sort());
  }
  expect(new Set(looks.map((look) => look.palette)).size).toBe(byName.palette.choices.length);
});

test('the same run of numbers rolls the same looks, and the top of the range is safe', () => {
  expect(many(20, 7)).toEqual(many(20, 7));
  expect(many(20, 7)).not.toEqual(many(20, 8));
  const look = roll(() => 0.9999999999999999);
  for (const name of ROLLED.slice(0, 9)) expect(look[name], name).toEqual(expect.any(String));
  expect(Object.keys(roll(() => 0.5))).toEqual(ROLLED);
  expect(roll(() => 0).whole).toBe(true);
});

test('a roll starts from one of the three plain presets, the immersive one three times in four', () => {
  const looks = many(4000);
  for (const preset of ['division', 'immersive', 'closeup']) {
    const share = looks.filter((look) => look.preset === preset).length / looks.length;
    const [low, high] = preset === 'immersive' ? [0.71, 0.79] : [0.095, 0.155];
    expect(share, preset).toBeGreaterThan(low);
    expect(share, preset).toBeLessThan(high);
    // None of them is a whole look, which would bring colours of its own.
    expect(PRESET_COLOURS[preset], preset).toBeUndefined();
    for (const name of ['shape', 'line', 'tint', 'backdrop', 'filter', 'filter2']) {
      expect(defaults(preset)[name], `${preset} ${name}`).toBe(defaults()[name]);
    }
  }
  expect(new Set(looks.map((look) => look.preset)).size).toBe(3);
});

test('the three sliders stay near what the rolled preset gives them', () => {
  {
    for (const look of many(3000, 3)) {
      const preset = look.preset;
      const base = defaults(preset);
      // Half a step of slack for landing on the slider's own steps.
      expect(look.peak, preset).toBeGreaterThanOrEqual(Math.max(0.05, base.peak * 0.85 - 0.005));
      expect(look.peak, preset).toBeLessThanOrEqual(base.peak * 1.25 + 0.005);
      expect(look.speed, preset).toBeGreaterThanOrEqual(Math.max(2, base.speed * 0.4 - 0.5));
      expect(look.speed, preset).toBeLessThanOrEqual(base.speed * 1.2 + 0.5);
      expect(look.rows, preset).toBeGreaterThanOrEqual(Math.max(10, base.rows * 0.5 - 0.5));
      expect(look.rows, preset).toBeLessThanOrEqual(Math.min(120, base.rows * 1.5 + 0.5));
      expect(Number.isInteger(look.speed) && Number.isInteger(look.rows), preset).toBe(true);
      expect(look.peak, preset).toBe(Number(look.peak.toFixed(2)));
    }
  }
});

test('the sliders do move, to both sides of the preset’s value', () => {
  const base = defaults('immersive');
  const looks = many(1500).filter((look) => look.preset === 'immersive');
  for (const name of ['peak', 'speed', 'rows']) {
    expect(looks.some((look) => look[name] < base[name]), name).toBe(true);
    expect(looks.some((look) => look[name] > base[name]), name).toBe(true);
  }
  // Slower more often than faster.
  expect(looks.filter((look) => look.speed < base.speed).length).toBeGreaterThan(looks.length * 0.6);
  expect(Math.max(...looks.map((look) => look.speed))).toBeLessThanOrEqual(36);
});

const manyWild = (count, seed = 1) => {
  const random = seeded(seed);
  return Array.from({ length: count }, () => roll(random, true));
};
// What sets how the ridge answers the music.
const REACTIVITY = ['gamma', 'floorCut', 'gain', 'attack', 'decay'];

test('a wild roll sets the look, the shape, the depth and the lens, and never the music reactivity', () => {
  expect(ROLLED_WILD.slice(0, ROLLED.length)).toEqual(ROLLED);
  for (const look of manyWild(200)) expect(Object.keys(look)).toEqual(ROLLED_WILD);
  for (const name of REACTIVITY) expect(ROLLED_WILD, name).not.toContain(name);
  for (const s of SETTINGS) {
    if (s.folder === 'music reactivity' || s.folder === 'cover' || s.sticky) expect(ROLLED_WILD, s.name).not.toContain(s.name);
    if (s.kind === 'number' && ['shape', 'depth', 'camera'].includes(s.folder)) expect(ROLLED_WILD, s.name).toContain(s.name);
  }
  expect(ROLLED_WILD).toEqual(expect.arrayContaining(['flow', 'rising', 'tilt', 'fov', 'lineWidth', 'spacing']));
  expect(ROLLED_WILD).not.toContain('drift');
});

test('every value of a wild roll is one the options allow', () => {
  for (const look of manyWild(1500)) {
    for (const name of ROLLED_WILD) {
      const s = byName[name];
      if (s.kind === 'number') {
        expect(look[name], name).toBeGreaterThanOrEqual(s.min);
        expect(look[name], name).toBeLessThanOrEqual(s.max);
        // On one of the slider's own steps.
        expect(Math.abs(look[name] / s.step - Math.round(look[name] / s.step)), `${name} ${look[name]}`).toBeLessThan(1e-6);
      } else if (s.kind === 'boolean') {
        expect(look[name], name).toEqual(expect.any(Boolean));
      } else if (name === 'colours') {
        expect(findPalette(look.palette).gradients.map((g) => g.name)).toContain(look.colours);
      } else {
        // A look put together stands on a preset that is not listed but opens from a link.
        expect(name === 'preset' ? [...s.choices, ...UNLISTED] : s.choices, `${name} ${look[name]}`).toContain(look[name]);
      }
    }
    expect(['spreadsheet', 'channels']).not.toContain(look.backdrop);
    expect(look.shape).not.toBe('traces');
    for (const filter of ['plotarea', 'teletext']) {
      expect(look.filter).not.toBe(filter);
      expect(look.filter2).not.toBe(filter);
    }
    if (look.filter !== 'none') expect(look.filter2).not.toBe(look.filter);
  }
});

test('a wild roll reaches the whole of every slider, yet leaves most near the preset', () => {
  const looks = manyWild(6000);
  for (const name of ROLLED_WILD) {
    const s = byName[name];
    if (s.kind !== 'number') continue;
    const seen = looks.map((look) => look[name]);
    // A roll stops short of the top of a slider it is kept from the whole of.
    const most = ROLL_MOST[name] ?? s.max;
    const reach = most - s.min;
    expect(Math.min(...seen), name).toBeLessThanOrEqual(s.min + reach * 0.05);
    expect(Math.max(...seen), name).toBeGreaterThanOrEqual(most - reach * 0.05);
    expect(Math.max(...seen), name).toBeLessThanOrEqual(most);
    // More than half land within a quarter of the slider of where the rolled preset has it.
    const near = looks.filter((look) => Math.abs(look[name] - defaults(look.preset)[name]) <= reach * 0.25).length;
    expect(near / looks.length, name).toBeGreaterThan(0.5);
  }
});

test('a wild roll puts any entry in any slot, with no leaning to the plain ones', () => {
  const looks = manyWild(6000);
  const share = (name, value, among = looks) => among.filter((look) => look[name] === value).length / among.length;
  // A scene takes the shapes and skies it lists, so these hold for the rolls with none.
  const plain = looks.filter((look) => look.scene === 'none');
  expect(share('shape', 'flat', plain)).toBeLessThan(0.15);
  expect(share('filter', 'none', plain)).toBeLessThan(0.1);
  expect(share('backdrop', 'plain', plain)).toBeLessThan(0.12);
  // Two heavy filters at once can come up, as a plain roll never allows.
  expect(looks.some((look) => look.filter !== 'none' && look.filter2 !== 'none' && ![look.filter, look.filter2].some((name) => FINISHES.includes(name)))).toBe(true);
  expect(new Set(looks.map((look) => look.filter2)).size).toBe(byName.filter.choices.filter((choice) => !['plotarea', 'teletext'].includes(choice)).length);
  expect(share('flow', 'towards live')).toBeGreaterThan(0.28);
  expect(share('flow', 'towards live')).toBeLessThan(0.39);
  expect(share('rising', true)).toBeGreaterThan(0.45);
  expect(share('rising', true)).toBeLessThan(0.55);
});

test('a plain roll is as it was beside a wild one', () => {
  expect(Object.keys(together(seeded(5), false))).toEqual(ROLLED);
  expect(roll(seeded(5))).toEqual(roll(seeded(5), false));
  expect(manyWild(10, 4)).toEqual(manyWild(10, 4));
});

test('some rolls land in a scene, and stay within what it takes', () => {
  const random = seeded(7);
  const looks = Array.from({ length: 4000 }, () => together(random));
  const scenic = looks.filter((look) => look.scene !== 'none');
  expect(scenic.length / looks.length).toBeGreaterThan(0.15);
  expect(scenic.length / looks.length).toBeLessThan(0.25);
  for (const look of looks) {
    expect(fitted({ ...defaults(look.preset), ...look })).toMatchObject(look);
    for (const name of OBJECTS) {
      expect(Number.isInteger(look[name])).toBe(true);
      expect(look[name]).toBeGreaterThanOrEqual(0);
      expect(look[name]).toBeLessThanOrEqual(byName[name].max);
      if (!SLOTS.scene.find((entry) => entry.name === look.scene).objects?.includes(name)) expect(look[name]).toBe(0);
    }
  }
  expect(scenic.some((look) => OBJECTS.some((name) => look[name] > 0))).toBe(true);
  expect(scenic.some((look) => OBJECTS.every((name) => look[name] === 0))).toBe(true);
});
test('a roll respects what is locked', () => {
  const random = seeded(11);
  for (let i = 0; i < 500; i++) {
    expect(roll(random, false, { scene: 'sea' }).scene).toBe('sea');
    expect(roll(random, false, { scene: 'none' }).scene).toBe('none');
    expect(roll(random, true, { shape: 'galaxy' }).scene).toBe('none');
    expect(roll(random, false, { line: 'petrol' }).scene).toMatch(/^(none|sea)$/);
  }
});

test('the camera is sent to either side, in and out, and its target a little way off', () => {
  const random = seeded(9);
  const views = Array.from({ length: 2000 }, () => rollView(random));
  for (const view of views) {
    expect(Math.abs(view.turn)).toBeLessThanOrEqual(0.7);
    expect(view.zoom).toBeGreaterThanOrEqual(1 / 1.6 - 1e-9);
    expect(view.zoom).toBeLessThanOrEqual(1.6 + 1e-9);
    expect(Math.abs(view.pan[0])).toBeLessThanOrEqual(3);
    expect(Math.abs(view.pan[1])).toBeLessThanOrEqual(1.5);
    expect(view.pan[2]).toBe(0);
  }
  expect(views.some((view) => view.turn < -0.5) && views.some((view) => view.turn > 0.5)).toBe(true);
  expect(views.some((view) => view.zoom < 0.7) && views.some((view) => view.zoom > 1.45)).toBe(true);
});

test('some rolls are a preset as it is, a 2D one more often than a 3D one, with at most one filter added', () => {
  const random = seeded(13);
  const looks = Array.from({ length: 6000 }, () => roll(random));
  const whole = looks.filter((look) => look.whole);
  const flat = whole.filter((look) => look.scene === 'none');
  const scenic = whole.filter((look) => look.scene !== 'none');
  expect(flat.length / looks.length).toBeGreaterThan(0.26);
  expect(flat.length / looks.length).toBeLessThan(0.34);
  expect(scenic.length / looks.length).toBeGreaterThan(0.075);
  expect(scenic.length / looks.length).toBeLessThan(0.125);
  for (const { whole: _, ...look } of whole) {
    // Never one of the plain presets a look is put together from.
    expect(['immersive', 'closeup', 'division']).not.toContain(look.preset);
    expect(Object.keys(look).sort()).toEqual(SETTINGS.map((s) => s.name).sort());
    const base = defaults(look.preset);
    const changed = Object.keys(look).filter((name) => look[name] !== base[name]);
    expect(changed.length, look.preset).toBeLessThanOrEqual(1);
    if (changed[0] === 'filter') expect(base.filter).toBe('none');
    if (changed[0] === 'filter2') {
      expect(base.filter).not.toBe('none');
      expect(FINISHES).toContain(look.filter2);
      expect(look.filter2).not.toBe(look.filter);
    }
    if (changed.length) expect(changed[0]).toMatch(/^filter2?$/);
    expect(fitted(look)).toEqual(look);
  }
  const added = whole.filter((look) => look.filter !== defaults(look.preset).filter || look.filter2 !== defaults(look.preset).filter2);
  expect(added.length / whole.length).toBeGreaterThan(0.25);
  expect(added.length / whole.length).toBeLessThan(0.5);
  // Every preset turns up.
  expect(new Set(whole.map((look) => look.preset)).size).toBe(byName.preset.choices.length - 1);
});

test('a wild roll is always put together', () => {
  const random = seeded(17);
  for (let i = 0; i < 1000; i++) expect(roll(random, true).whole).toBeUndefined();
});

test('a preset as it is keeps to what is locked', () => {
  const random = seeded(19);
  for (let i = 0; i < 1000; i++) {
    const look = roll(random, false, { palette: 'nord', colours: 'frost', scene: 'none' });
    expect(look.scene).toBe('none');
    // A look put together leaves held colours to be kept by what puts it on.
    if (look.whole) expect([look.palette, look.colours]).toEqual(['nord', 'frost']);
    const sea = roll(random, false, { scene: 'sea' });
    if (sea.whole) expect(sea.preset).toBe('bathtime');
  }
});

test('rolls that keep out of the 3D scenes never land in one', () => {
  const random = seeded(23);
  for (let i = 0; i < 2000; i++) {
    for (const wild of [false, true]) {
      const look = roll(random, wild, {}, { flat: true });
      // The highway is a flat scene, a picture more than a place: these rolls may take it.
      expect(['none', 'highway']).toContain(look.scene);
      // Nor the lines the scenes take, the heaviest to draw.
      expect(['mercury', 'petrol', 'turf', 'sand', 'tiles', 'dust', 'skin', 'dirt', 'snow', 'lava'], `${wild}`).not.toContain(look.line);
      for (const name of OBJECTS) if (name !== 'sparks' && name !== 'notes') expect(look[name], name).toBe(0);
    }
  }
  // A scene or line that is held is held all the same.
  expect(roll(random, false, { scene: 'hills' }, { flat: true }).scene).toBe('hills');
  expect(roll(random, false, { line: 'lava' }, { flat: true }).line).toBe('lava');
});
