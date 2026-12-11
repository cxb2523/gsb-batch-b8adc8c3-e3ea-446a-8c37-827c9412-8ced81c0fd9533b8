import { expect, test } from 'vitest';
import {
  FLOWS, LAYOUTS, OPENING_PALETTE, OPENING_PRESET, PRESETS, PRESET_COLOURS, SETTINGS, SHELVED, UNLISTED, decode, defaults, encode, readLook,
  writeLook,
} from '../src/settings.js';
import { PALETTES, findPalette } from '../src/palettes.js';
import { SLOTS, findEntry } from '../src/looks/index.js';

const byName = Object.fromEntries(SETTINGS.map((s) => [s.name, s]));

test('the table has the 80 settings', () => {
  expect(SETTINGS.length).toBe(80);
  expect(byName.peak).toMatchObject({ default: 0.25, min: 0.05, max: 1.5, step: 0.01, label: 'height', group: 'basic' });
  expect(byName.gamma).toMatchObject({ group: 'more', folder: 'music reactivity' });
  expect(byName.lineWidth).toMatchObject({ label: 'line width', group: 'more', folder: 'shape' });
  expect(byName.rising).toMatchObject({ kind: 'boolean', default: false, folder: 'motion' });
  expect(byName.drift).toMatchObject({ kind: 'boolean', default: false, folder: 'camera' });
  expect(byName.demoSpread).toMatchObject({ default: 0.27, label: 'spread', group: 'more', folder: 'cover' });
  expect(SETTINGS.map((s) => s.name).slice(0, 3)).toEqual(['preset', 'palette', 'colours']);
  expect(SETTINGS.slice(0, 3).map((s) => s.label)).toEqual(['visual preset', 'palette', 'colours']);
  expect(byName.pause).toMatchObject({ kind: 'boolean', default: false, label: 'pause on silence', sticky: true });
  expect(byName.sync).toMatchObject({ kind: 'number', default: 0, min: -300, max: 300, folder: 'motion', sticky: true });
});

test('every setting says what it does in one short line', () => {
  for (const s of SETTINGS) {
    expect(s.help, s.name).toEqual(expect.any(String));
    expect(s.help.length, s.name).toBeGreaterThan(10);
    expect(s.help.length, s.name).toBeLessThanOrEqual(90);
    expect(s.help, s.name).not.toMatch(/\n/);
  }
});

test('defaults encode to nothing', () => expect(encode(defaults(), null)).toBe(''));

test('the opening preset has the sleeve’s defaults, and immersive pulsr’s own', () => {
  expect(PRESETS.slice(0, 3)).toEqual(['division', 'immersive', 'closeup']);
  expect([OPENING_PRESET, OPENING_PALETTE]).toEqual(['division', 'greyscale']);
  expect(defaults()).toMatchObject({
    preset: 'division', palette: 'greyscale', colours: 'white', rows: 80, speed: 12, peak: 0.25, span: 0.7, fadeCurve: 0, tilt: 40,
  });
  expect(defaults('immersive')).toMatchObject({
    preset: 'immersive', palette: 'greyscale', colours: 'white', peak: 0.6, speed: 30, rows: 51, lineWidth: 1.25, noise: 0,
    span: 1, spacing: 0.38, depthScale: 0.39, fadeCurve: 0.75, alpha: 0.85, tilt: 18,
  });
  // What the two share.
  expect(defaults('immersive').gamma).toBe(defaults().gamma);
  expect(Object.keys(defaults('immersive'))).toEqual(Object.keys(defaults()));
});

test('the closer presets are pulsr’s own from another seat', () => {
  const { preset: a, tilt: tiltA, ...immersive } = defaults('immersive');
  // Close up: a wide lens, nearly level, in whatever colours are showing.
  const { preset: b, tilt: tiltB, fov: fovB, ...closeup } = defaults('closeup');
  const { fov: fovA, ...rest } = immersive;
  expect(closeup).toEqual(rest);
  expect([tiltA, tiltB, fovB]).toEqual([18, 5, 75]);
  expect(PRESET_COLOURS.closeup).toBeUndefined();
  expect(LAYOUTS.closeup).toEqual({ sleeve: false, framing: 17.7, target: [0, 2.53, -7.05], back: 1.17 });
  // No other preset stands back from a shape's own layout.
  for (const [name, layout] of Object.entries(LAYOUTS)) if (name !== 'closeup') expect(layout.back, name).toBeUndefined();
  // A link written under the preset's old name opens it.
  expect(decode('preset=inyoface').values.preset).toBe('closeup');
  expect(encode(defaults('closeup'), null)).toBe('preset=closeup');
  expect(defaults('sheet')).toEqual({
    ...defaults('immersive'), preset: 'sheet', tilt: 2, flow: 'towards live', trench: 0.25, rows: 100, speed: 50,
  });
  expect(LAYOUTS.sheet).toEqual({ sleeve: false, framing: 15.75, target: [0, 3, -7] });
  expect(decode('preset=trenchrun').values.preset).toBeUndefined();
  expect(defaults().flow).toBe('away');
  expect(FLOWS).toEqual(['away', 'towards live']);
  // No preset has the camera drift.
  for (const preset of PRESETS) expect(defaults(preset).drift, preset).toBe(false);
});

test('the presets are named, each once, in lower case', () => {
  expect(PRESETS.length).toBeGreaterThanOrEqual(20);
  expect(new Set(PRESETS).size).toBe(PRESETS.length);
  for (const preset of PRESETS) expect(preset).toMatch(/^[a-z0-9]{2,12}$/);
});

test('a preset brings colours that exist, and its link is its name alone', () => {
  for (const [preset, own] of Object.entries(PRESET_COLOURS)) {
    expect([...PRESETS, ...SHELVED], preset).toContain(preset);
    const palette = findPalette(own.palette);
    expect(palette.name, preset).toBe(own.palette);
    expect(palette.gradients.map((g) => g.name), preset).toContain(own.colours);
    expect(defaults(preset), preset).toMatchObject({ palette: own.palette, colours: own.colours });
  }
  for (const preset of PRESETS.slice(1)) {
    expect(encode(defaults(preset), null), preset).toBe(`preset=${preset}`);
    const { values } = decode(`preset=${preset}`);
    expect({ ...defaults(values.preset, values.palette), ...values }, preset).toEqual(defaults(preset));
  }
});

test('bathtime is the sea with things in it, and its link is its name alone', () => {
  expect(PRESETS).toContain('bathtime');
  expect(defaults('bathtime')).toMatchObject({ scene: 'sea', line: 'mercury', grain: 0, ducks: 5, balls: 3, cubes: 0, rows: 200, palette: 'catppuccin', colours: 'latte mauve-peach' });
  expect(encode(defaults('bathtime'), null)).toBe('preset=bathtime');
  expect(LAYOUTS.bathtime).toEqual({ sleeve: false, framing: 12.7 });
});
test('bliss is the hills with things on them, and its link is its name alone', () => {
  expect(PRESETS).toContain('bliss');
  expect(defaults('bliss')).toMatchObject({ scene: 'hills', line: 'turf', backdrop: 'summer', grain: 0, balls: 6, cubes: 0, trees: 0, ducks: 0, palette: 'solarized', colours: 'light blue-green' });
  expect(encode(defaults('bliss'), null)).toBe('preset=bliss');
});

test('the dunes preset is the dunes with worms in them, and its link is its name alone', () => {
  expect(PRESETS).toContain('dunes');
  expect(defaults('dunes')).toMatchObject({ scene: 'dunes', line: 'sand', backdrop: 'moons', grain: 0, balls: 4, cubes: 0, worms: 3, trees: 0, palette: 'rose-pine', colours: 'moon gold-love' });
  expect(encode(defaults('dunes'), null)).toBe('preset=dunes');
});

test('the vapor preset is the checked floor with things on it, and its link is its name alone', () => {
  expect(PRESETS).toContain('vapor');
  expect(defaults('vapor')).toMatchObject({ scene: 'vapor', line: 'tiles', backdrop: 'retrosun', filter: 'vhs', fov: 47, grain: 0, balls: 3, teapots: 2, prisms: 2, busts: 2, cubes: 0, palette: 'solarized', colours: 'light blue-magenta' });
  expect(encode(defaults('vapor'), null)).toBe('preset=vapor');
});

test('the moon preset is the moon with a lander on it and ships over it, and its link is its name alone', () => {
  expect(PRESETS).toContain('moon');
  expect(defaults('moon')).toMatchObject({ scene: 'moon', line: 'dust', backdrop: 'earthrise', filter: 'arcade', fov: 38, grain: 0, balls: 3, ships: 3, landers: 1, cubes: 0, palette: 'greyscale', colours: 'grey-white' });
  expect(encode(defaults('moon'), null)).toBe('preset=moon');
});

test('the motocross preset is the track with riders on it, and its link is its name alone', () => {
  expect(PRESETS).toContain('motocross');
  expect(defaults('motocross')).toMatchObject({ scene: 'motocross', line: 'dirt', backdrop: 'summer', peak: 0.7, grain: 0, riders: 4, balls: 0, cubes: 0, spread: 0, palette: 'solarized', colours: 'light blue-magenta' });
  expect(encode(defaults('motocross'), null)).toBe('preset=motocross');
  expect(decode('preset=motocross&riders=5').values.riders).toBe(5);
  expect(LAYOUTS.motocross).toEqual({ sleeve: false, framing: 12.7 });
});

test('the northpole preset is the pole at Christmas with snow falling, and its link is its name alone', () => {
  expect(PRESETS).toContain('northpole');
  expect(defaults('northpole')).toMatchObject({
    scene: 'northpole', line: 'snow', backdrop: 'aurora', filter: 'flurry', grain: 0,
    baubles: 5, presents: 3, candycanes: 12, firs: 10, snowmen: 3, sleigh: 1, balls: 0, cubes: 0, palette: 'nord', colours: 'frost',
  });
  expect(encode(defaults('northpole'), null)).toBe('preset=northpole');
  expect(decode('preset=northpole&sleigh=0').values.sleigh).toBe(0);
  expect(LAYOUTS.northpole).toEqual({ sleeve: false, framing: 12.7 });
});

test('the highway preset is the note board with its string, its five colours and its gems, and its link is its name alone', () => {
  expect(PRESETS).toContain('highway');
  expect(defaults('highway')).toMatchObject({
    scene: 'highway', line: 'string', tint: 'frets', backdrop: 'eclipse', grain: 0,
    notes: 14, balls: 0, rows: 80, spacing: 2, speed: 54, palette: 'tokyo-night', colours: 'teal-blue', filter2: 'tiltshift', lensFocus: 0.75, lensSway: 0,
  });
  expect(encode(defaults('highway'), null)).toBe('preset=highway');
  expect(decode('preset=highway&notes=4').values.notes).toBe(4);
  expect(LAYOUTS.highway).toEqual({ sleeve: false, framing: 23, view: { position: [0.18, 8.58, 23.29], target: [0.03, 2.25, -6.13] } });
});

test('the hellscape preset is the river of lava with skulls dropping in, and its link is its name alone', () => {
  expect(PRESETS).toContain('hellscape');
  expect(defaults('hellscape')).toMatchObject({
    scene: 'hellscape', line: 'lava', backdrop: 'cinders', grain: 0,
    skulls: 6, spires: 10, ribs: 2, balls: 0, cubes: 0, palette: 'gruvbox', colours: 'yellow-red',
  });
  expect(encode(defaults('hellscape'), null)).toBe('preset=hellscape');
  expect(decode('preset=hellscape&skulls=8').values.skulls).toBe(8);
  expect(LAYOUTS.hellscape).toEqual({ sleeve: false, framing: 12.7 });
});

test('the snare preset is the drum with plectrums and a key on it, and its link is its name alone', () => {
  expect(PRESETS).toContain('snare');
  expect(defaults('snare')).toMatchObject({ scene: 'snare', line: 'skin', backdrop: 'plain', peak: 0.7, fov: 33, grain: 0, plectrums: 4, drumkey: 1, balls: 0, cubes: 0, spread: 0, palette: 'tokyo-night', colours: 'teal-blue' });
  expect(encode(defaults('snare'), null)).toBe('preset=snare');
  expect(LAYOUTS.snare).toEqual({ sleeve: false, framing: 12.7 });
});

test('a shelved preset is not offered, and a link to it opens the opening preset', () => {
  expect(SHELVED).toEqual(['milkyway', 'sheet', 'highrise']);
  for (const preset of SHELVED) {
    expect(PRESETS, preset).not.toContain(preset);
    expect(decode(`preset=${preset}`).values.preset, preset).toBeUndefined();
  }
});

test('every preset has a layout, and a setting within range for each default', () => {
  for (const preset of PRESETS) {
    const d = defaults(preset);
    // A shape with a layout of its own brings it; on the flat ridge the preset names one.
    const layout = findEntry('shape', d.shape).layout ?? LAYOUTS[preset];
    expect(layout, preset).toBeDefined();
    expect(layout.sleeve || layout.framing > 0, preset).toBeTruthy();
    for (const s of SETTINGS) {
      if (s.kind === 'number') {
        expect(d[s.name], `${preset} ${s.name}`).toBeGreaterThanOrEqual(s.min);
        expect(d[s.name], `${preset} ${s.name}`).toBeLessThanOrEqual(s.max);
      }
      if (s.choices) expect(s.name === 'preset' ? [...s.choices, ...UNLISTED] : s.choices, `${preset} ${s.name}`).toContain(d[s.name]);
    }
  }
  expect(LAYOUTS.division).toEqual({ sleeve: true });
});

test('a flow is written with pluses and read back', () => {
  expect(encode({ ...defaults('immersive'), flow: 'towards live' }, null)).toBe('preset=immersive&flow=towards+live');
  expect(decode('flow=towards+live').values.flow).toBe('towards live');
  expect(decode('flow=sideways').values.flow).toBeUndefined();
  expect(decode('flow=towards').values.flow).toBeUndefined();
  expect(decode('flow=towards+blended').values.flow).toBeUndefined();
  expect(encode(defaults('sheet'), null)).toBe('preset=sheet');
});

test('colour is apart from the preset', () => {
  // A palette changes nothing but colour, under either preset.
  for (const preset of PRESETS) {
    const { palette, colours, ...shape } = defaults(preset, 'nord');
    const { palette: p0, colours: c0, ...shape0 } = defaults(preset);
    // A preset whose own palette is the one asked for keeps its own entry of it.
    const own = PRESET_COLOURS[preset]?.palette === 'nord' ? PRESET_COLOURS[preset].colours : 'frost';
    expect([palette, colours], preset).toEqual(['nord', own]);
    expect(shape).toEqual(shape0);
  }
  // A preset changes nothing about colour.
  expect(defaults('immersive', 'nord')).toMatchObject({ palette: 'nord', colours: 'frost' });
});

test('a link is written against the defaults of its own preset and palette', () => {
  expect(encode(defaults('immersive'), null)).toBe('preset=immersive');
  expect(encode(defaults('division', 'nord'), null)).toBe('palette=nord');
  expect(encode({ ...defaults('immersive', 'nord'), colours: 'aurora', rows: 80 }, null))
    .toBe('preset=immersive&palette=nord&colours=aurora&rows=80');
  // A name with a space in it is written with a plus.
  expect(encode({ ...defaults('division', 'catppuccin'), colours: 'latte blue-pink' }, null)).toBe('palette=catppuccin&colours=latte+blue-pink');
  expect(decode('palette=catppuccin&colours=latte+blue-pink').values.colours).toBe('latte blue-pink');
  // The sleeve's value for a setting is a change under the other preset, and the other way round.
  expect(encode({ ...defaults(), rows: 51 }, null)).toBe('rows=51');
  const back = decode(encode({ ...defaults('immersive', 'nord'), peak: 0.9 }, null));
  expect({ ...defaults(back.values.preset, back.values.palette), ...back.values }).toEqual({ ...defaults('immersive', 'nord'), peak: 0.9 });
});

test('a look survives a round trip', () => {
  const v = { ...defaults('immersive', 'nord'), colours: 'aurora', peak: 0.9, rows: 60, rising: true, drift: true };
  const view = { position: [1, 7.5, 22], target: [0, 1.5, -4] };
  const back = decode(encode(v, view));
  expect({ ...defaults(back.values.preset, back.values.palette), ...back.values }).toEqual(v);
  expect(back.view).toEqual(view);
});

test('numbers are written at their step’s precision', () => {
  expect(encode({ ...defaults(), peak: 0.9, rows: 60, lineWidth: 2, gamma: 5, noise: 0.05 }, null))
    .toBe('peak=0.90&rows=60&gamma=5.0&lineWidth=2.00&noise=0.050');
});

test('every setting round-trips at a non-default value', () => {
  const v = defaults();
  for (const s of SETTINGS) {
    if (s.kind === 'number') v[s.name] = s.default === s.max ? s.min : s.max;
    if (s.kind === 'boolean') v[s.name] = !s.default;
  }
  expect(decode(encode(v, null)).values).toEqual({
    ...Object.fromEntries(SETTINGS.filter((s) => s.kind !== 'choice').map((s) => [s.name, v[s.name]])),
  });
});

test('a bad fragment yields defaults and never throws', () => {
  for (const f of ['peak=1e99&rows=-5&palette=<script>&colours=nope&preset=nope&bogus=1&speed=abc&view=1,2,NaN',
                   '%%%', '&&&===', 'view=9e9,0,0,0,0,0', 'peak=', 'rising=maybe', 'peak=%E0%A4%A&rows',
                   '__proto__=1&constructor=2', 'peak=1e999', 'peak=0x10', 'peak=Infinity']) {
    const { values, view } = decode(f);
    for (const [k, v] of Object.entries(values)) {
      const s = byName[k];
      expect(s).toBeDefined();
      if (s.kind === 'number') {
        expect(Number.isFinite(v)).toBe(true);
        expect(v).toBeGreaterThanOrEqual(s.min);
        expect(v).toBeLessThanOrEqual(s.max);
      }
    }
    expect(view).toBeNull();
  }
  expect(decode('peak=1e99').values.peak).toBe(1.5);
  expect(decode('rows=-5').values.rows).toBe(10);
  expect(decode('palette=<script>').values.palette).toBeUndefined();
  expect(decode('preset=nope').values.preset).toBeUndefined();
  expect(decode('preset=immersive').values.preset).toBe('immersive');
  expect(decode('peak=').values.peak).toBeUndefined();
  expect(decode('rising=maybe').values.rising).toBeUndefined();
  expect(decode('rising=true').values.rising).toBe(true);
  expect(decode(undefined)).toEqual({ values: {}, view: null });
});

test('colours are checked against the fragment’s palette, else the opening palette', () => {
  expect(decode('palette=nord&colours=aurora').values).toEqual({ palette: 'nord', colours: 'aurora' });
  expect(decode('colours=aurora&palette=nord').values.colours).toBe('aurora');
  expect(decode('palette=nord&colours=grey-white').values.colours).toBeUndefined();
  expect(decode('colours=grey-white').values.colours).toBe('grey-white');
  expect(decode('colours=aurora').values.colours).toBeUndefined();
});

test('view needs six finite numbers within bounds', () => {
  expect(decode('view=1,2,3,4,5,6').view).toEqual({ position: [1, 2, 3], target: [4, 5, 6] });
  expect(decode('view=1,2,3').view).toBeNull();
  expect(decode('view=1001,0,0,0,0,0').view).toBeNull();
});

// The time limits catch a freeze, not slowness.
test('a fragment over the length cap is dropped whole', () => {
  const t0 = performance.now();
  const { values, view } = decode('peak=' + '1'.repeat(100000) + 'x');
  expect(performance.now() - t0).toBeLessThan(1000);
  expect(values.peak).toBeUndefined();
  expect(view).toBeNull();
});

test('a long run of digits under the length cap fails the number pattern without a freeze', () => {
  const fragment = 'peak=' + '1'.repeat(1900) + 'x';
  expect(fragment.length).toBeLessThanOrEqual(2000);
  const t0 = performance.now();
  expect(decode(fragment).values.peak).toBeUndefined();
  expect(performance.now() - t0).toBeLessThan(1000);
});

test('an over-long fragment decodes to nothing', () => {
  const f = 'peak=0.9&view=1,2,3,4,5,6&' + 'a=1&'.repeat(600);
  expect(f.length).toBeGreaterThan(2000);
  expect(decode(f)).toEqual({ values: {}, view: null });
});

test('a view coordinate a hair below zero is written as 0.00', () => {
  const view = { position: [-1e-15, 9.5, 15.5], target: [0, -0.004, -7] };
  expect(encode(defaults(), view)).toBe('view=0.00,9.50,15.50,0.00,0.00,-7.00');
});

// The page gives a palette without colours that palette's first gradient.
test('every palette and gradient pair survives a round trip, under either preset', () => {
  for (const preset of PRESETS) {
    for (const { name: palette, gradients } of PALETTES) {
      for (const { name: colours } of gradients) {
        const { values } = decode(encode({ ...defaults(preset, palette), colours }, null));
        const back = { ...defaults(values.preset, values.palette), ...values };
        expect([back.preset, back.palette, back.colours]).toEqual([preset, palette, colours]);
      }
    }
  }
});

test('a look as text is what a link carries, and the opening look is spelled out', () => {
  expect(writeLook(defaults(), null)).toBe('preset=division');
  const neon = { ...defaults('immersive'), line: 'neon', peak: 0.7 };
  expect(writeLook(neon, null)).toBe(encode(neon, null));
  expect(writeLook(neon, null)).toBe('preset=immersive&line=neon&peak=0.70');
  const view = { position: [1, 2, 3], target: [0, 2, -7] };
  expect(writeLook(defaults(), view)).toBe('view=1.00,2.00,3.00,0.00,2.00,-7.00');
});

test('a look written as text reads back as the same look', () => {
  const view = { position: [1, 2, 3], target: [0, 2, -7] };
  for (const preset of PRESETS) {
    const values = { ...defaults(preset), tilt: 33 };
    const look = readLook(writeLook(values, view));
    expect({ ...defaults(look.values.preset, look.values.palette), ...look.values }, preset).toEqual(values);
    expect(look.view, preset).toEqual(view);
  }
  expect(readLook(writeLook(defaults(), null))).toEqual({ values: { preset: 'division' }, view: null });
});

test('a whole link reads as the look after its #, with space round it forgiven', () => {
  const look = { values: { preset: 'immersive', line: 'neon' }, view: null };
  expect(readLook('preset=immersive&line=neon')).toEqual(look);
  expect(readLook('  https://pulsrviz.app/#preset=immersive&line=neon\n')).toEqual(look);
  expect(readLook('app://pulsr/#preset=immersive&line=neon')).toEqual(look);
  expect(readLook('#preset=immersive&line=neon')).toEqual(look);
});

test('text that is no look reads as nothing, rather than as the opening look', () => {
  for (const text of ['', '   ', 'hello', 'https://pulsrviz.app/', 'https://example.com/#top', 'preset=nosuch', 'line', 'a=b&c=d', '#']) {
    expect(readLook(text), text).toBeNull();
  }
  expect(readLook(undefined)).toBeNull();
  expect(readLook(null)).toBeNull();
  expect(readLook('x'.repeat(5000))).toBeNull();
  // One setting it knows is enough, and what it does not know is dropped.
  expect(readLook('nonsense=1&tilt=20')).toEqual({ values: { tilt: 20 }, view: null });
});

test('every list is offered in alphabetical order, with "none" ahead of the rest', () => {
  // The presets have the opening one ahead of the rest, where "none" would be.
  const inOrder = (names) => {
    if (names[0] === OPENING_PRESET) names = ['none', ...names.slice(1)];
    const rest = names.filter((name) => name !== 'none');
    expect(names.indexOf('none')).toBeLessThanOrEqual(0);
    expect(rest).toEqual([...rest].sort((a, b) => a.localeCompare(b, 'en')));
  };
  for (const s of SETTINGS.filter((s) => s.kind === 'choice')) {
    // A list in groups is in order group by group, and is its groups end to end, after
    // "none" where it has one.
    if (s.groups) {
      for (const group of s.groups) inOrder(group.choices);
      expect(s.choices.filter((name) => name !== 'none')).toEqual(s.groups.flatMap((group) => group.choices));
      inOrder(s.choices.slice(0, 2));
    } else if (s.choices) inOrder(s.choices);
    else for (const palette of SETTINGS.find((other) => other.name === 'palette').choices) inOrder(s.choicesFor(palette));
  }
  // The presets are in two groups: the ridge on its own, then the ridge in a scene.
  const { groups, choices } = SETTINGS.find((s) => s.name === 'preset');
  expect(groups.map((group) => group.label)).toEqual(['2D', '3D']);
  // Immersive and closeup are presets that are not listed, and still open from a link.
  expect(UNLISTED).toEqual(['immersive', 'closeup']);
  expect([...choices, ...UNLISTED].sort()).toEqual([...PRESETS].sort());
  for (const preset of UNLISTED) {
    expect(choices).not.toContain(preset);
    expect(decode(`preset=${preset}`).values.preset).toBe(preset);
  }
  // The opening preset heads the list, where every visit starts.
  expect(choices[0]).toBe('division');
  expect(groups[0].choices[0]).toBe('division');
  // The 2D presets have no scene, or one that is itself flat.
  for (const preset of groups[0].choices) expect(['none', 'highway'], preset).toContain(defaults(preset).scene);
  for (const preset of groups[1].choices) expect(defaults(preset).scene, preset).not.toBe('none');
  expect(groups[1].choices).toEqual(['bathtime', 'bliss', 'dunes', 'hellscape', 'moon', 'motocross', 'northpole', 'snare', 'vapor']);
  // The lines are in two groups: for the ridge on its own, then those the scenes take.
  const lines = SETTINGS.find((s) => s.name === 'line');
  expect(lines.groups.map((group) => group.label)).toEqual(['2D', '3D']);
  expect([...lines.choices].sort()).toEqual(SLOTS.line.map((entry) => entry.name).sort());
  expect(lines.groups[1].choices).toEqual(['dirt', 'dust', 'lava', 'mercury', 'petrol', 'sand', 'skin', 'snow', 'tiles', 'turf']);
  // A flat scene's lines are with the 2D ones.
  for (const scene of SLOTS.scene) for (const line of scene.lines ?? []) expect(lines.groups[scene.flat ? 0 : 1].choices, scene.name).toContain(line);
  // The two lists of filters are in the filters' four kinds, every filter in one of them.
  for (const name of ['filter', 'filter2']) {
    const filters = SETTINGS.find((s) => s.name === name);
    expect(filters.groups.map((group) => group.label)).toEqual(['modifiers', 'overlays', 'text', 'distort']);
    expect([...filters.choices].sort()).toEqual(SLOTS.filter.map((entry) => entry.name).sort());
    expect(filters.choices[0]).toBe('none');
    expect(filters.groups.find((group) => group.label === 'text').choices).toEqual(['braille', 'teletext', 'tty', 'typewriter']);
    expect(filters.default).toBe('none');
  }
  // No other list is in groups.
  expect(SETTINGS.filter((s) => s.groups).map((s) => s.name)).toEqual(['preset', 'line', 'filter', 'filter2']);
  // The order of the list is not the order things are kept in: what comes first stays the default.
  expect(SETTINGS.find((s) => s.name === 'preset').default).toBe(OPENING_PRESET);
  expect(SETTINGS.find((s) => s.name === 'shape').default).toBe('flat');
});

test('the liquid metal lines are among the choices, and the plasma backdrop is not', () => {
  expect(byName.line.choices).toEqual(expect.arrayContaining(['mercury', 'petrol']));
  expect(byName.backdrop.choices).not.toContain('plasma');
  for (const [slot, name] of [['line', 'mercury'], ['line', 'petrol']]) {
    expect(findEntry(slot, name).build, name).toEqual(expect.any(Function));
  }
});

test('a link naming a backdrop that became a filter opens with that filter', () => {
  for (const name of ['flurry', 'storm', 'deepend']) {
    expect(byName.backdrop.choices).not.toContain(name);
    expect(byName.filter.choices).toContain(name);
  }
  expect(byName.backdrop.choices).not.toContain('pane');
  expect(decode('backdrop=flurry').values).toEqual({ backdrop: 'plain', filter: 'flurry' });
  expect(decode('backdrop=pane').values).toEqual({ backdrop: 'cityglow', filter: 'windowpane' });
  // The first filter slot left empty takes it, whether the link or the preset fills the other.
  expect(decode('backdrop=storm&filter=vignette').values).toEqual({ backdrop: 'plain', filter: 'vignette', filter2: 'storm' });
  expect(decode('preset=magma&backdrop=deepend').values).toEqual({ preset: 'magma', backdrop: 'plain', filter2: 'deepend' });
  // With both slots taken, or the filter already on, nothing is added.
  expect(decode('backdrop=deepend&filter=vignette&filter2=fringe').values).toEqual({ backdrop: 'plain', filter: 'vignette', filter2: 'fringe' });
  expect(decode('preset=snowday&backdrop=flurry').values).toEqual({ preset: 'snowday', backdrop: 'plain' });
});

test('a link that names a line style that is a shape now opens that shape', () => {
  expect(SETTINGS.find((s) => s.name === 'line').choices).not.toContain('traces');
  expect(SETTINGS.find((s) => s.name === 'shape').choices).toContain('traces');
  // The shape the link names gives way, in either order, and the line is left plain.
  for (const link of ['line=traces', 'line=traces&shape=vinyl', 'shape=vinyl&line=traces']) {
    const { values } = decode(link);
    expect(values.shape, link).toBe('traces');
    expect(values.line, link).toBeUndefined();
  }
  expect(defaults('polygraph').shape).toBe('traces');
  expect(defaults('polygraph').line).toBe(defaults('division').line);
});
