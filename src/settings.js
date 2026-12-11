// The settings table, and its encoding into a link fragment (the text after `#`).
//
// A visual preset is a set of defaults: the ridge's shape and motion, the camera, and the
// look (the scene the ridge stands in and the objects in it, the shape the rows are laid
// on, what a line is made of, how it is coloured, what is behind it and the filters over
// it). The table's own defaults are the opening preset's, which draws the ridge as a record
// sleeve; PRESET_VALUES holds what each of the others changes. Colour is apart: the
// palette and the colours picked from it stay the same from preset to preset, except that
// a preset listed in PRESET_COLOURS brings its own.
import { PALETTES, findPalette } from './palettes.js';
import { FILTER_KINDS as KINDS, LISTED, listedAs } from './looks/manifest.js';

// The presets are of two kinds, and are offered as two groups: those that are the ridge
// on its own, with a backdrop behind it (2D), and those that put it in a scene (3D). A
// scene that says it is `flat` is a picture more than a place, and its preset is with the 2D.
export const FLAT_PRESETS = [
  'division', 'immersive', 'closeup',
  'sumi', 'vlookup', 'blip', 'borealis', 'magma', 'diorama', 'funnies', 'lightspeed', '4am', 'p100', 'openlate',
  'lido', 'llama', 'redpill', 'snowday', 'bside', 'ttyl', 'harmonics', 'polygraph',
  'nosta', 'camino', 'struggler', 'lighthole', 'dmg', 'heatgraph', 'mirrorhole', 'fizzy', 'ttyworld', 'bart', 'helltube', 'sub', 'cathode', 'pulse', 'tower', 'bold', 'moshtext', 'spacedots', '3ddvd',
  'saver', 'og', 'walldots', 'floob', 'runner', 'spacecam', 'tspin', 'elevate', 'woims', 'obi', 'flashy', 'highway',
];
export const SCENE_PRESETS = ['bathtime', 'bliss', 'dunes', 'vapor', 'moon', 'snare', 'motocross', 'northpole', 'hellscape'];
export const PRESETS = [...FLAT_PRESETS, ...SCENE_PRESETS];
// Presets that are kept below but not offered for now: a link to one opens the opening preset.
// What they are made of (the towards-live flow and the trench, the totem shape, the skyline
// line) stays in the options.
export const SHELVED = ['milkyway', 'sheet', 'highrise'];
// Presets that are not in the list but still open from a link: the two ways of standing
// the ridge up that a random look is put together on. Most of the 2D presets are built on
// them, and they stay presets so that links to them, old ones included, keep working.
export const UNLISTED = ['immersive', 'closeup'];
// Which way the rows travel. Away: born at the front with the sound, receding. Towards
// live: coming at the camera, as if flying forwards, every row showing the live shape.
export const FLOWS = ['away', 'towards live'];
export const OPENING_PRESET = PRESETS[0];
export const OPENING_PALETTE = PALETTES[0].name;

const num = (name, def, min, max, step, label = name, group = 'basic') => ({
  name, kind: 'number', default: def, min, max, step, label, group,
});
const more = (folder) => ({ group: 'more', folder });

// The names of a list in the order they are offered in: alphabetical, whatever order they
// are kept in, with "none" ahead of the rest.
const listed = (names) => [...names].sort((a, b) => (b === 'none') - (a === 'none') || a.localeCompare(b, 'en'));

const flag = (name, def, folder, label = name) => ({ name, kind: 'boolean', default: def, label, ...more(folder) });
// A choice among the entries of one of a look's slots; the slot's first is the default.
const slot = (name, label = name, from = name) => ({
  name, kind: 'choice', default: LISTED[from][0].name, label, group: 'look', choices: listed(LISTED[from].map((entry) => entry.name)),
});
// The filters' kinds, each in the order it is offered in. A list of filters is none, then
// each kind in turn under a heading of its own.
const FILTER_KINDS = KINDS.map(({ label, names }) => ({ label, choices: listed(names) }));
// The lines in two groups: those for the ridge on its own (2D), and those the scenes take
// (3D), each a whole surface with a finish of its own and the heaviest lines to draw.
export const SCENE_LINES = [...new Set(LISTED.scene.filter((entry) => !entry.flat).flatMap((entry) => entry.lines ?? []))];
const LINE_KINDS = [
  { label: '2D', choices: listed(LISTED.line.map((entry) => entry.name).filter((name) => !SCENE_LINES.includes(name))) },
  { label: '3D', choices: listed(SCENE_LINES) },
];
const filters = (name, label = name) => ({
  ...slot(name, label, 'filter'), choices: ['none', ...FILTER_KINDS.flatMap((kind) => kind.choices)], groups: FILTER_KINDS,
});

// The 2D presets as they are offered: the opening one, where every visit starts, at the
// top, and the rest in order after it.
const FLAT_LISTED = [OPENING_PRESET, ...listed(FLAT_PRESETS.filter((name) => name !== OPENING_PRESET && !UNLISTED.includes(name)))];

export const SETTINGS = [
  {
    name: 'preset', kind: 'choice', default: OPENING_PRESET, label: 'visual preset', group: 'basic',
    choices: [...FLAT_LISTED, ...listed(SCENE_PRESETS)],
    // How the options set the choices out: each group under a heading of its own.
    groups: [{ label: '2D', choices: FLAT_LISTED }, { label: '3D', choices: listed(SCENE_PRESETS) }],
  },
  {
    name: 'palette', kind: 'choice', default: OPENING_PALETTE, label: 'palette', group: 'basic',
    choices: listed(PALETTES.map((p) => p.name)),
  },
  {
    name: 'colours', kind: 'choice', default: PALETTES[0].gradients[0].name, label: 'colours', group: 'basic',
    choicesFor: (paletteName) => listed(findPalette(paletteName).gradients.map((g) => g.name)),
  },
  slot('scene', '3d scene'),
  slot('shape'),
  { ...slot('line'), choices: LINE_KINDS.flatMap((kind) => kind.choices), groups: LINE_KINDS },
  slot('tint'),
  slot('backdrop'),
  filters('filter'),
  filters('filter2', 'second filter'),
  // How many of each object a scene has in it: none to begin with.
  ...LISTED.object.map(({ name, most }) => ({
    name, kind: 'number', default: 0, min: 0, max: most, step: 1, label: name, group: 'objects',
  })),
  num('peak', 0.25, 0.05, 1.5, 0.01, 'height'),
  num('speed', 12, 2, 80, 1), // rows per second; rowMs = 1000 / speed
  num('rows', 80, 10, 240, 1, 'depth'),
  ...[
    ['gamma', 4, 1, 8, 0.1, 'music reactivity'],
    ['floorCut', 0.6, 0, 0.9, 0.01, 'music reactivity'],
    ['gain', 1.15, 0.5, 3, 0.05, 'music reactivity'],
    ['attack', 0.67, 0.05, 1, 0.01, 'motion'],
    ['decay', 0.5, 0.05, 1, 0.01, 'motion'],
    flag('rising', false, 'motion'),
    { name: 'flow', kind: 'choice', default: FLOWS[0], label: 'flow', choices: FLOWS, ...more('motion') },
    // Holds the ridge still while nothing is heard. `sticky`: a change of preset leaves it be.
    { ...flag('pause', false, 'motion', 'pause on silence'), sticky: true },
    // Milliseconds added to how far the picture is held back for files the page plays,
    // for speakers that lag more or less than the browser reports.
    { name: 'sync', kind: 'number', default: 0, min: -300, max: 300, step: 10, label: 'file sound sync', ...more('motion'), sticky: true },
    ['lineWidth', 1.4, 0.5, 6, 0.05, 'shape', 'line width'],
    ['spread', 1, 0, 4, 0.1, 'shape'],
    ['smooth', 0.1, 0, 0.6, 0.01, 'shape'],
    ['grain', 0.03, 0, 0.3, 0.01, 'shape'],
    ['noise', 0.03, 0, 0.1, 0.005, 'shape'],
    ['span', 0.7, 0.2, 2, 0.01, 'shape'],
    ['edgeTaper', 0.22, 0, 0.5, 0.01, 'shape'],
    ['axisCurve', 0.75, 0.4, 1.2, 0.01, 'shape'],
    ['trench', 0, 0, 0.6, 0.01, 'shape'],
    ['spacing', 0.3, 0.05, 2, 0.01, 'depth'],
    ['depthScale', 1, 0.2, 1.5, 0.01, 'depth'],
    ['fadeCurve', 0, 0, 3, 0.05, 'depth'],
    ['alpha', 1, 0.1, 1, 0.01, 'depth'],
    ['fov', 30, 15, 75, 1, 'camera'],
    ['tilt', 40, 2, 75, 1, 'camera'], // degrees the front view looks down from
    // Off in every preset; the page turns it on for a visit that opens without a link.
    flag('drift', false, 'camera'),
    // The tiltshift filter's lens: where its band of focus lies (a share of the picture's
    // height from the top), half how deep the band is, how far it is turned (degrees), how
    // strong the blur outside it is and how far from the band it takes to get there, and
    // how much the band moves with the music.
    ['lensFocus', 0.56, 0, 1, 0.01, 'lens', 'focus height'],
    ['lensDepth', 0.06, 0, 0.5, 0.01, 'lens', 'focus depth'],
    ['lensAngle', 0, -60, 60, 1, 'lens', 'angle'],
    ['lensBlur', 1, 0, 2, 0.05, 'lens', 'blur'],
    ['lensRamp', 0.3, 0.05, 1, 0.01, 'lens', 'falloff'],
    ['lensSway', 1, 0, 1, 0.05, 'lens', 'sway'],
    // The made-up signal the cover plays: where its peaks stand and how they move.
    ['demoSpread', 0.27, 0.05, 0.5, 0.01, 'cover', 'spread'],
    ['demoPeaks', 7, 1, 16, 1, 'cover', 'peaks'],
    ['demoHeight', 1, 0.2, 3, 0.05, 'cover', 'height'],
    ['demoWidth', 1, 0.3, 3, 0.05, 'cover', 'width'],
    ['demoRate', 13, 1, 30, 0.5, 'cover', 'rate'],
    ['demoSparse', 3, 1, 6, 0.1, 'cover', 'sparse'],
  ].map((entry) => {
    if (!Array.isArray(entry)) return entry;
    const [name, def, min, max, step, folder, label] = entry;
    return { ...num(name, def, min, max, step, label), ...more(folder) };
  }),
];

// One line on what each setting does, in plain words, for the panel to show on hover.
const HELP = {
  preset: 'a whole look at once: shape, motion, camera, and for some their own colours',
  palette: 'the family of colour schemes to pick colours from',
  colours: 'the background and the blend of colours along the lines',
  scene: 'a 3D place for the ridge, with its own ground, sky and things; none leaves the ridge alone',
  shape: 'what the rows are laid out on: a flat plane, or something else entirely',
  line: 'what each line is made of, and what fills the space under it',
  tint: 'how colours from the palette are spread over the lines, and how they change',
  backdrop: 'what is behind and around the ridge',
  filter: 'an effect over the whole finished picture',
  filter2: 'another effect, applied after the first',
  peak: 'how tall the loudest peaks stand',
  speed: 'how many new lines are drawn each second',
  rows: 'how many lines are on screen, front to back',
  gamma: 'contrast: higher flattens quiet sounds so only loud ones stand out',
  floorCut: 'ignores anything quieter than this, so background hiss stays flat',
  gain: 'overall boost to how strongly the lines react',
  attack: 'how quickly a line jumps up when the music gets louder',
  decay: 'how quickly a line falls back when the music gets quieter',
  rising: 'the newest line slides in from the front instead of starting in place',
  flow: 'which way the lines travel: away from you, or towards you as if flying forwards',
  pause: 'holds the picture still while nothing is playing',
  sync: 'for your own files: moves the picture later (or earlier) to line up with the sound, in ms',
  lineWidth: 'how thick the lines are',
  spread: 'how far each peak bleeds into its neighbours, making peaks wider',
  smooth: 'rounds off sharp corners along a line',
  grain: 'adds roughness to the peaks',
  noise: 'adds a slight wiggle to the flat parts of a line',
  span: 'how much of each line’s width the music fills; past 1, straight lines grow wider',
  edgeTaper: 'how gently peaks shrink towards the two ends of the music’s span',
  axisCurve: 'bends the bass-to-treble axis: lower gives the bass more room',
  trench: 'flattens a channel down the middle, leaving walls on either side',
  spacing: 'the gap between one line and the next',
  depthScale: 'how tall the back lines are compared with the front ones',
  fadeCurve: 'how quickly lines fade out towards the back',
  alpha: 'how solid the lines are: lower is fainter',
  fov: 'the lens angle: wider exaggerates depth, narrower flattens it',
  tilt: 'how steeply the front view looks down on the ridge',
  drift: 'a slow automatic sway of the camera, until you move it',
  lensFocus: 'where the tiltshift filter is sharp, from the top of the picture to the bottom',
  lensDepth: 'how deep the tiltshift filter\'s band of sharp focus is',
  lensAngle: 'how far the tiltshift filter\'s band of focus is turned',
  lensBlur: 'how strong the tiltshift filter\'s blur is outside its focus',
  lensRamp: 'how far from its focus the tiltshift filter\'s blur takes to grow',
  lensSway: 'how much the tiltshift filter\'s focus moves with the music',
  demoSpread: 'cover only: how far from the middle the made-up peaks stand',
  demoPeaks: 'cover only: how many made-up peaks there are',
  demoHeight: 'cover only: how tall the made-up peaks are',
  demoWidth: 'cover only: how wide the made-up peaks are',
  demoRate: 'cover only: how fast the made-up peaks flicker',
  demoSparse: 'cover only: how seldom each made-up peak is up',
  ...Object.fromEntries(LISTED.object.map(({ name }) => [name, `how many ${name} are in the scene`])),
};
for (const s of SETTINGS) s.help = HELP[s.name];

// The objects, each a setting of its own name.
export const OBJECTS = LISTED.object.map((entry) => entry.name);

// pulsr's own shape and view.
const IMMERSIVE = {
  peak: 0.6, speed: 30, rows: 51, lineWidth: 1.25, noise: 0, span: 1,
  spacing: 0.38, depthScale: 0.39, fadeCurve: 0.75, alpha: 0.85, tilt: 18,
};
const CLOSEUP = { ...IMMERSIVE, tilt: 5, fov: 75 };
const SHEET = { ...IMMERSIVE, tilt: 2, flow: 'towards live', trench: 0.25, rows: 100, speed: 50 };
// What each preset changes from the table. `closeup` is pulsr's own through a wide lens
// from close in and almost level; `sheet` has rows that come at the camera, all showing
// the live shape, so their near edge is in view. The presets after those are whole
// looks: one entry from each of the look's slots, the settings that suit them, and (in
// PRESET_COLOURS) a palette.
const PRESET_VALUES = {
  division: {},
  immersive: IMMERSIVE,
  closeup: CLOSEUP,
  sheet: SHEET,
  // A city of towers, one per band, seen through a rainy window late at night.
  '4am': {
    ...IMMERSIVE, line: 'skyline', backdrop: 'cityglow', filter: 'windowpane', filter2: 'glowup',
    rows: 30, spacing: 0.5, speed: 8, peak: 0.55, attack: 0.5, decay: 0.3, fadeCurve: 1, tilt: 8, fov: 35,
  },
  // The ridge smeared and folded into a turning kaleidoscope, the colours drifting through
  // the palette, as the media players' visualisers did.
  llama: { ...IMMERSIVE, line: 'neon', tint: 'chameleon', filter: 'echo', filter2: 'kaleido', lineWidth: 2 },
  // Flying down a snaking tunnel made of the last few seconds, towards a glowing cloud.
  lightspeed: { ...SHEET, shape: 'wormhole', tint: 'prism', backdrop: 'nebula', filter: 'glowup', filter2: 'fringe', fov: 45 },
  // Northern lights over the ridge and rising off it, mirrored in a still lake.
  borealis: {
    ...IMMERSIVE, shape: 'puddle', line: 'veils', tint: 'borealis', backdrop: 'aurora',
    rows: 40, speed: 12, peak: 0.5, attack: 0.3, decay: 0.2,
  },
  // A shadow box of cut-card hills against an evening sky.
  diorama: {
    ...IMMERSIVE, line: 'papercut', backdrop: 'dusk', filter: 'vignette',
    rows: 30, spacing: 0.6, peak: 0.45, depthScale: 1.3, speed: 4, smooth: 0.5, spread: 3, edgeTaper: 0.1,
    fadeCurve: 0, alpha: 1, tilt: 10, fov: 22,
  },
  // Mountains brushed in ink, paling into mist on paper under a red sun.
  sumi: {
    ...IMMERSIVE, line: 'nib', tint: 'haze', backdrop: 'smokies',
    rows: 24, spacing: 0.5, peak: 0.5, depthScale: 1.4, speed: 5, attack: 0.3, decay: 0.2, smooth: 0.4, spread: 2.5,
    grain: 0, fadeCurve: 0.5, alpha: 1, tilt: 10, fov: 25,
  },
  // The ridge as a terminal draws it, on an old television.
  ttyl: { ...IMMERSIVE, filter: 'tty', filter2: 'telly' },
  // Falling code, and the ridge standing in it.
  redpill: { ...IMMERSIVE, backdrop: 'glyphfall', filter: 'glowup', lineWidth: 1.5 },
  // A few rows bent from neon tube, each beat lighting a new colour.
  openlate: {
    ...IMMERSIVE, tint: 'onetwo', filter: 'tubes', filter2: 'vignette',
    rows: 10, spacing: 0.6, speed: 3, lineWidth: 3, fadeCurve: 0, alpha: 1, tilt: 4, fov: 30,
  },
  // Rows born molten that cool and crust over as they go back, throwing sparks.
  magma: { ...IMMERSIVE, line: 'sparks', tint: 'embers', backdrop: 'cinders', sparks: 6, filter: 'glowup', peak: 0.55, tilt: 8 },
  // Satin ribbons over the bottom of a sunlit swimming pool.
  lido: {
    ...IMMERSIVE, line: 'ribbon', tint: 'oilslick', filter: 'deepend',
    lineWidth: 3, rows: 30, spacing: 0.5, speed: 12,
  },
  // The ridge printed on cheap newsprint, the plates jumping on every hit.
  funnies: {
    ...IMMERSIVE, tint: 'onetwo', filter: 'pressrun', filter2: 'fringe', lineWidth: 3, rows: 30, spacing: 0.5,
  },
  // A radar screen: the history sweeping round the dial as a web in phosphor green.
  blip: { ...IMMERSIVE, shape: 'radar', line: 'grid', tint: 'p7', filter: 'telly' },
  // A spiral galaxy of sound under a sky full of stars.
  milkyway: { ...IMMERSIVE, shape: 'galaxy', line: 'fairy', tint: 'prism', backdrop: 'stargazer', filter: 'glowup' },
  // Sheets of ice on a little planet in the snow.
  snowday: { ...IMMERSIVE, shape: 'smallworld', line: 'glass', filter: 'flurry', filter2: 'vignette' },
  // A record turning, its grooves cut by the music.
  bside: { ...IMMERSIVE, shape: 'vinyl', filter: 'vignette' },
  // A calm sea of metal with rubber ducks afloat on it, and chrome balls and checked cubes
  // dropped on the beat.
  bathtime: {
    ...IMMERSIVE, scene: 'sea', line: 'mercury', backdrop: 'dusk', rows: 200, spacing: 0.37, speed: 80, span: 2, spread: 0, edgeTaper: 0.26,
    grain: 0, ducks: 5, balls: 3,
  },
  // Green downs under a clear sky, the music raising hills in the lawn, with chrome balls
  // dropped on the beat to roll about on it.
  bliss: {
    ...IMMERSIVE, scene: 'hills', line: 'turf', backdrop: 'summer', peak: 0.7, rows: 200, spacing: 0.37, speed: 80, span: 2, spread: 0, edgeTaper: 0.26,
    grain: 0, balls: 6,
  },
  // A desert under two moons, the music raising dunes in the sand, chrome balls dropped on
  // the beat to roll about on it and great worms swimming through the dunes far off.
  dunes: {
    ...IMMERSIVE, scene: 'dunes', line: 'sand', backdrop: 'moons', peak: 0.7, rows: 200, spacing: 0.37, speed: 80, span: 2, spread: 0, edgeTaper: 0.26,
    grain: 0, balls: 4, worms: 3,
  },
  // A polished floor of checks under a banded sun, on a worn tape and through a wide
  // lens, the music heaving the floor up into hills, with busts on granite plinths to
  // either side, cubes of glass afloat over it, and chrome balls and teapots dropped on
  // the beat.
  vapor: {
    ...IMMERSIVE, scene: 'vapor', line: 'tiles', backdrop: 'retrosun', peak: 0.7, rows: 200, spacing: 0.37, speed: 80, span: 2, spread: 0, edgeTaper: 0.26,
    filter: 'vhs', fov: 47, tilt: 17, grain: 0, balls: 3, teapots: 2, prisms: 2, busts: 2,
  },
  // The surface of a moon under a black sky with the Earth in it, on an arcade monitor: the
  // music raising peaks in the dust, each throwing a long hard shadow, a lander standing on
  // the plain, ships passing overhead, and chrome balls dropped on the beat to bounce
  // slowly about.
  moon: {
    ...IMMERSIVE, scene: 'moon', line: 'dust', backdrop: 'earthrise', peak: 0.7, rows: 200, spacing: 0.37, speed: 80, span: 2, spread: 0, edgeTaper: 0.26,
    filter: 'arcade', fov: 38, grain: 0, balls: 3, ships: 3, landers: 1,
  },
  // A snare drum on its stand on a dark stage, seen from over it: the music swelling its
  // skin from rim to rim, with plectrums and a drum key dropped to lie on it.
  snare: {
    ...IMMERSIVE, scene: 'snare', line: 'skin', backdrop: 'plain', peak: 0.7, rows: 200, spacing: 0.21, speed: 60, span: 2, spread: 0, edgeTaper: 0.26,
    fov: 33, grain: 0, plectrums: 4, drumkey: 1,
  },
  // A motocross track through green hills, the music raising jumps in its dirt, and
  // riders coming up it over them, each in a lane of its own.
  motocross: {
    ...IMMERSIVE, scene: 'motocross', line: 'dirt', backdrop: 'summer', peak: 0.7, rows: 200, spacing: 0.37, speed: 80, span: 2, spread: 0, edgeTaper: 0.26,
    grain: 0, riders: 4,
  },
  // The North Pole at Christmas, under the northern lights with snow falling: the music
  // raising drifts in the snow, the pole and a lit cabin behind it, firs hung with lamps,
  // candy canes and snowmen round about, baubles and presents dropped on the beat, and a
  // sleigh crossing the sky every so often.
  northpole: {
    ...IMMERSIVE, scene: 'northpole', line: 'snow', backdrop: 'aurora', peak: 0.7, rows: 200, spacing: 0.37, speed: 80, span: 2, spread: 0, edgeTaper: 0.26,
    filter: 'flurry', grain: 0, baubles: 5, presents: 3, candycanes: 12, firs: 10, snowmen: 3, sleigh: 1,
  },
  // A river of lava through black cliffs, a volcano erupting behind it, and skulls dropped
  // on the beat to bounce about.
  hellscape: {
    ...IMMERSIVE, scene: 'hellscape', line: 'lava', backdrop: 'cinders', peak: 0.7, rows: 200, spacing: 0.37, speed: 80, span: 2, spread: 0, edgeTaper: 0.26,
    grain: 0, skulls: 6, spires: 10, ribs: 2,
  },
  // A note highway floating in space: five lanes in their five colours, the live row the
  // string across its strike line, and gems riding under the rows towards it.
  highway: {
    ...IMMERSIVE, scene: 'highway', line: 'string', tint: 'frets', backdrop: 'eclipse', filter: 'glowup', filter2: 'tiltshift',
    peak: 0.49, rows: 80, spacing: 2, speed: 54, spread: 1.1, fadeCurve: 0.65, alpha: 1, grain: 0, notes: 14,
    lensFocus: 0.75, lensDepth: 0.12, lensSway: 0,
  },
  // A tower of lit windows, the history climbing its sides.
  highrise: { ...IMMERSIVE, shape: 'totem', line: 'skyline', filter: 'glowup' },
  // A spreadsheet of the spectrum's figures, with the ridge as an area chart floating over it.
  vlookup: {
    ...IMMERSIVE, line: 'area', tint: 'series', backdrop: 'spreadsheet', filter: 'plotarea',
    rows: 10, spacing: 0.6, speed: 3, peak: 0.65, grain: 0, fadeCurve: 0.2, alpha: 1, lineWidth: 1.5, tilt: 14, fov: 30,
  },
  // A command centre's graph in a 90s anime: the history as two bundles of waves in tubes
  // of light, one in blues and pinks and one in oranges and reds, crawling across a plot in
  // opposite directions between glowing rails, held to film's frame rate and worn by film
  // and tape.
  harmonics: {
    ...IMMERSIVE, shape: 'bundle', line: 'wireframe', tint: 'redshift', backdrop: 'graticule', filter: 'cel',
    rows: 56, speed: 51, peak: 0.34, lineWidth: 2, spread: 0, smooth: 0.2, trench: 0.2, grain: 0, noise: 0, span: 1, edgeTaper: 0.15,
    fadeCurve: 1, alpha: 1, fov: 15,
  },
  // The same command centre's bank of scopes: four for bands of the sound, from the sub
  // bass to the treble, and one for the whole of it, each tracing its live spectrum up a lane
  // between bars of slowly turning colour, held to film's frame rate and worn by film and tape.
  polygraph: {
    ...IMMERSIVE, shape: 'traces', backdrop: 'channels', filter: 'cel',
    speed: 60, peak: 0.5, lineWidth: 2, spread: 0, smooth: 0, grain: 0, noise: 0, edgeTaper: 0, gamma: 3.7,
  },
  // A pencil sketch mirrored in a puddle at dusk, its colours drifting, played back off a
  // worn tape.
  nosta: {
    ...IMMERSIVE, shape: 'puddle', line: 'sketch', tint: 'chameleon', backdrop: 'dusk', filter: 'glowup',
    filter2: 'vhs', peak: 0.3, speed: 35, rows: 52, rising: true, lineWidth: 3.8, spread: 2.9, grain: 0,
    noise: 0.03, span: 0.96, edgeTaper: 0.31, depthScale: 1.34, fadeCurve: 0.5, fov: 29, tilt: 20,
  },
  // A little planet of scope traces under a daydream sky, with a storm blowing across it.
  camino: {
    ...CLOSEUP, shape: 'smallworld', line: 'scope', tint: 'sonar', backdrop: 'daydream', filter: 'storm',
    filter2: 'glowup', peak: 0.61, rows: 33, lineWidth: 4.05, spread: 1.2, grain: 0.05, span: 0.79,
    edgeTaper: 0.29, spacing: 0.31, depthScale: 0.65, alpha: 0.75, fov: 72,
  },
  // The ridge rolling itself up into veils of light under an eclipse, each beat a new
  // colour.
  struggler: {
    ...IMMERSIVE, shape: 'rollup', line: 'veils', tint: 'onetwo', backdrop: 'eclipse', peak: 0.58, speed: 22,
    rows: 33,
  },
  // Down a tunnel of dripping paint towards the stars, bent from neon tube on an old
  // television.
  lighthole: {
    ...IMMERSIVE, shape: 'wormhole', line: 'drip', tint: 'haze', backdrop: 'stargazer', filter: 'tubes',
    filter2: 'telly', peak: 0.62, speed: 31, rows: 61, lineWidth: 1.2, noise: 0.01, span: 0.82, spacing: 0.39,
    fadeCurve: 1.1, alpha: 0.87, fov: 32, tilt: 28,
  },
  // A sketch in a puddle under a banded sun, on a pocket games console's little green
  // screen.
  dmg: {
    shape: 'puddle', line: 'sketch', tint: 'glitter', backdrop: 'retrosun', filter: 'vignette',
    filter2: 'pocket', peak: 0.45, rows: 76, lineWidth: 1.35, smooth: 0.12, grain: 0.1, noise: 0.025,
    span: 0.68, edgeTaper: 0.1, trench: 0.02, spacing: 0.58, depthScale: 0.25, alpha: 0.99,
  },
  // A grid on a pocket console's screen, seen through a thermal camera, glittering on the
  // cymbals.
  heatgraph: {
    ...IMMERSIVE, line: 'grid', tint: 'glitter', filter: 'pocket', filter2: 'thermal', peak: 0.82, speed: 26,
    rows: 88, lineWidth: 3.2, spread: 2.4, smooth: 0.11, grain: 0.1, noise: 0.02, span: 0.56, edgeTaper: 0.23,
    axisCurve: 0.78, trench: 0.22, spacing: 0.25, depthScale: 0.55, fadeCurve: 0.8, fov: 33, tilt: 24,
  },
  // A carved tunnel towards a glowing cloud, folded in half down the middle.
  mirrorhole: {
    ...IMMERSIVE, shape: 'wormhole', tint: 'relief', backdrop: 'nebula', filter: 'mirror', filter2: 'fringe',
    peak: 0.75, speed: 33, rows: 50, rising: true, lineWidth: 1.45, spread: 3.1, smooth: 0.25, noise: 0.005,
    span: 0.9, axisCurve: 0.82, trench: 0.15, fadeCurve: 1.05, alpha: 0.96, fov: 39, tilt: 39,
  },
  // Crackling arcs in oil-slick colours under a sky full of stars.
  fizzy: {
    ...IMMERSIVE, line: 'zap', tint: 'oilslick', backdrop: 'stargazer', filter: 'glowup', peak: 0.58, speed: 34,
    rows: 62,
  },
  // A little planet of wool yarn in falling code, typed out on a typewriter.
  ttyworld: {
    shape: 'smallworld', line: 'yarn', tint: 'oilslick', backdrop: 'glyphfall', filter: 'glowup',
    filter2: 'typewriter', peak: 0.61, speed: 13, rows: 73, smooth: 0.46, span: 0.72, trench: 0.05,
    spacing: 0.25, depthScale: 0.96, fadeCurve: 0.55, alpha: 0.76, fov: 31, tilt: 45,
  },
  // A little planet of neon, burning hot where the sound lasts, folded in half down the
  // middle.
  bart: {
    ...IMMERSIVE, shape: 'smallworld', line: 'neon', tint: 'thermal', filter: 'glowup', filter2: 'mirror',
    peak: 0.75, speed: 22, rows: 30,
  },
  // A hallway brushed in ink, its rows molten, folded in half down the middle.
  helltube: {
    ...CLOSEUP, shape: 'hallway', line: 'nib', tint: 'embers', filter: 'mirror', filter2: 'glowup', peak: 0.72,
    speed: 16, rows: 99, lineWidth: 0.75, spread: 2.9, smooth: 0.11, grain: 0.04, noise: 0.085, span: 0.93,
    edgeTaper: 0.29, axisCurve: 0.62, trench: 0.03, depthScale: 0.38, fadeCurve: 1.05, alpha: 0.75, fov: 71,
  },
  // A spiky pipe laid towards the camera, seen on a radar tube through a body-worn camera.
  sub: {
    ...CLOSEUP, shape: 'plumbing', tint: 'onetwo', filter: 'scope', filter2: 'bodycam', peak: 0.64, speed: 49,
    rows: 40, rising: true, flow: 'towards live', lineWidth: 4.45, spread: 1.1, smooth: 0.21, grain: 0.04,
    noise: 0.005, span: 0.94, axisCurve: 0.83, trench: 0.1, spacing: 0.3, alpha: 0.91, fov: 73, tilt: 28,
  },
  // A hallway of cut card in the mist, through a rainy window onto an arcade monitor.
  cathode: {
    ...IMMERSIVE, shape: 'hallway', line: 'papercut', tint: 'prism', backdrop: 'smokies', filter: 'windowpane',
    filter2: 'arcade', peak: 0.65, speed: 29, rising: true, lineWidth: 1.8, spread: 1.1, smooth: 0.11,
    grain: 0.04, span: 0.98, edgeTaper: 0.26, axisCurve: 0.77, trench: 0.05, depthScale: 0.45, fov: 19,
    tilt: 20,
  },
  // Panes of glass fading into a lit haze, flying for ever into the ridge among the stars.
  pulse: {
    line: 'glass', tint: 'recede', backdrop: 'stargazer', filter: 'vortex', filter2: 'haze', peak: 0.24,
    speed: 13, rows: 91, lineWidth: 1.75, spread: 1.4, smooth: 0.23, grain: 0.13, noise: 0.065, span: 0.81,
    axisCurve: 1, depthScale: 0.72, fadeCurve: 1.95, alpha: 0.68, fov: 63, tilt: 23,
  },
  // A column of neon in falling code, drawn in radar phosphor on an old television.
  tower: {
    ...CLOSEUP, shape: 'totem', line: 'neon', tint: 'p7', backdrop: 'glyphfall', filter: 'telly',
    filter2: 'tubes', peak: 0.56, speed: 33, rows: 62, rising: true, spread: 1.1, smooth: 0.06, grain: 0.18,
    noise: 0.005, span: 0.99, edgeTaper: 0.3, spacing: 0.37, depthScale: 0.42, fadeCurve: 0.35, alpha: 0.83,
    tilt: 12,
  },
  // Veils of light between two ridges, carved by the light of a studio's strip lights.
  bold: {
    shape: 'sandwich', line: 'veils', tint: 'relief', backdrop: 'studio', filter: 'fringe', filter2: 'vignette',
    peak: 0.3, rows: 79, rising: true, lineWidth: 3.2, spread: 1.5, smooth: 0.28, grain: 0.1, span: 0.79,
    edgeTaper: 0.09, trench: 0.11, alpha: 0.98, tilt: 31,
  },
  // Sparks off a little planet in teletext blocks over a spreadsheet, the video stream
  // breaking up.
  moshtext: {
    ...CLOSEUP, shape: 'smallworld', line: 'sparks', tint: 'teletext', backdrop: 'spreadsheet', filter: 'mosh',
    filter2: 'telly', speed: 35, rows: 53, lineWidth: 1.6, spread: 1.2, grain: 0.21, span: 0.97,
    edgeTaper: 0.32, spacing: 0.37, depthScale: 0.5, fadeCurve: 1.2, alpha: 0.84, fov: 68, tilt: 4,
  },
  // The ridge rolling up in dots of radar phosphor among the stars, in a tilted focus.
  spacedots: {
    ...IMMERSIVE, shape: 'rollup', line: 'dots', tint: 'p7', backdrop: 'stargazer', filter: 'fringe',
    filter2: 'tiltshift', peak: 0.93, speed: 31, lineWidth: 2, spread: 1.1, smooth: 0.12, noise: 0.005,
    span: 0.88, edgeTaper: 0.34, axisCurve: 0.66, trench: 0.12, alpha: 0.8, fov: 46, tilt: 20,
  },
  // Cut card on a slab bouncing round the screen like an old screen saver, on an arcade
  // monitor.
  '3ddvd': {
    ...IMMERSIVE, shape: 'bounce', line: 'papercut', tint: 'thermal', backdrop: 'stargazer', filter: 'arcade',
    peak: 0.92, speed: 37, rows: 58, flow: 'towards live', lineWidth: 1.3, spread: 1.3, smooth: 0.33,
    grain: 0.09, noise: 0.01, span: 0.98, axisCurve: 0.55, trench: 0.36, spacing: 0.37, depthScale: 0.6,
    alpha: 0.84, fov: 41, tilt: 68,
  },
  // Lightning round a twisted band, with pipes laid behind it, as an early 3D console drew
  // it.
  saver: {
    ...CLOSEUP, shape: 'mobius', line: 'zap', tint: 'oilslick', backdrop: 'pipes', filter: 'ps1', peak: 0.74,
    speed: 45, rows: 79, lineWidth: 1.55, spread: 2.2, noise: 0.005, span: 0.99, axisCurve: 0.78, trench: 0.18,
    spacing: 0.27, depthScale: 0.77, fadeCurve: 1.5, alpha: 0.37,
  },
  // Satin ribbons under a daydream sky, on a hi-fi's glowing display.
  og: {
    ...IMMERSIVE, line: 'ribbon', backdrop: 'daydream', filter: 'vfd', peak: 0.62, speed: 32, rows: 53,
    lineWidth: 1.3, spread: 1.2, smooth: 0.31, edgeTaper: 0.25, axisCurve: 0.74, spacing: 0.34, alpha: 0.61,
    fov: 57, tilt: 19,
  },
  // Lightning in a puddle under an eclipse, throwing sparks, on a stadium's screen of
  // lamps.
  walldots: {
    shape: 'puddle', line: 'zap', backdrop: 'eclipse', filter: 'ledwall', sparks: 3, peak: 0.51, rows: 78,
    lineWidth: 1.5, spread: 1.9, smooth: 0.07, grain: 0.08, span: 0.75, edgeTaper: 0.33, axisCurve: 0.77,
    spacing: 0.31, depthScale: 0.82, fadeCurve: 1.2, alpha: 0.91, tilt: 26,
  },
  // The ridge rolling up into polished tubes under the Earth in a black sky, in smoke and
  // pixel art.
  floob: {
    shape: 'rollup', line: 'chrome', backdrop: 'earthrise', filter: 'haze', filter2: 'pixelart', peak: 0.27,
    rows: 102, lineWidth: 6, spread: 1.5, smooth: 0.55, grain: 0.05, span: 0.63, edgeTaper: 0.18,
    axisCurve: 0.7, spacing: 0.26, depthScale: 1.12, alpha: 0.98, fov: 52, tilt: 37,
  },
  // A winding road drawn as a grid, the beats in its wake, seen from a racing drone.
  runner: {
    ...CLOSEUP, shape: 'joyride', line: 'grid', tint: 'wake', backdrop: 'earthrise', filter: 'fpv', peak: 0.86,
    rows: 70, rising: true, lineWidth: 2.65, spread: 1.3, grain: 0.08, noise: 0.005, span: 0.99,
    edgeTaper: 0.16, axisCurve: 0.57, trench: 0.04, depthScale: 0.41, fadeCurve: 0.65, alpha: 0.69, fov: 72,
    tilt: 57,
  },
  // A burning log coming at the camera under a ringed planet, on a security monitor.
  spacecam: {
    ...CLOSEUP, shape: 'barrel', line: 'flames', tint: 'oilslick', backdrop: 'gasgiant', filter: 'cctv',
    peak: 0.48, rows: 73, flow: 'towards live', lineWidth: 1.4, smooth: 0.12, noise: 0.005, span: 0.81,
    edgeTaper: 0.26, axisCurve: 0.74, depthScale: 0.43, alpha: 0.86, fov: 74, tilt: 16,
  },
  // Stacked blocks under the northern lights, seen from high up in a tilted focus.
  tspin: {
    line: 'bricks', tint: 'borealis', filter: 'tiltshift', peak: 0.26, speed: 13, rows: 69, lineWidth: 4.55,
    grain: 0.07, span: 0.77, axisCurve: 0.66, trench: 0.01, spacing: 0.33, depthScale: 1.13, alpha: 0.98,
    fov: 26, tilt: 50,
  },
  // A grid coming at the camera, drawn as a cyanotype.
  elevate: {
    ...IMMERSIVE, line: 'grid', filter: 'blueprint', peak: 0.61, speed: 31, rows: 31, flow: 'towards live',
    smooth: 0.18, grain: 0.04, span: 0.8, edgeTaper: 0.32, axisCurve: 0.76, spacing: 0.39, depthScale: 1.02,
    fadeCurve: 1, alpha: 0.83, fov: 46, tilt: 19,
  },
  // Lightning laid along a wandering path among the stars, on a vector monitor.
  woims: {
    ...CLOSEUP, shape: 'meander', line: 'zap', tint: 'oilslick', backdrop: 'stargazer', filter: 'vector',
    peak: 0.46, speed: 45, rising: true, lineWidth: 3.5, smooth: 0.21, span: 0.97, edgeTaper: 0.2,
    axisCurve: 1.04, trench: 0.5, spacing: 0.19, depthScale: 0.66, fadeCurve: 0.55, alpha: 0.78, fov: 70,
  },
  // A winding road into a haze, as a hologram in a dimmed room.
  obi: {
    ...IMMERSIVE, shape: 'joyride', tint: 'haze', filter: 'holo', peak: 0.64, rows: 52, lineWidth: 1.6,
    smooth: 0.09, grain: 0.12, noise: 0.015, span: 1.38, edgeTaper: 0.23, axisCurve: 0.73, fadeCurve: 0.35,
    alpha: 0.74, fov: 34,
  },
  // An area chart mirrored in a puddle under drifting embers, in a club's haze, as a 90s
  // anime reached a television.
  flashy: {
    ...IMMERSIVE, shape: 'puddle', line: 'area', tint: 'wake', backdrop: 'cinders', filter: 'haze',
    filter2: 'cel', peak: 0.59, speed: 36, lineWidth: 2.8, spread: 1.9, smooth: 0.58, noise: 0.005,
    trench: 0.02, depthScale: 0.36, fadeCurve: 0.7, alpha: 0.86, fov: 59,
  },
  // A teletext page on an old television: the ridge in chunky blocks of eight colours, under
  // a header with the time ticking.
  p100: {
    ...IMMERSIVE, tint: 'teletext', filter: 'teletext', filter2: 'telly',
    lineWidth: 3, rows: 34, peak: 0.5, speed: 12, tilt: 6, fov: 18,
  },
};
// A preset that is a whole look comes with colours of its own: a palette, and the entry
// of it to use. Picking the preset picks them; they can be changed afterwards like any other.
export const PRESET_COLOURS = {
  '4am': { palette: 'tokyo-night', colours: 'blue-red' },
  llama: { palette: 'dracula', colours: 'cyan-pink' },
  lightspeed: { palette: 'catppuccin', colours: 'mocha blue-pink' },
  borealis: { palette: 'nord', colours: 'aurora' },
  diorama: { palette: 'rose-pine', colours: 'dawn gold-love' },
  sumi: { palette: 'rose-pine', colours: 'dawn black' },
  ttyl: { palette: 'greyscale', colours: 'grey-white' },
  redpill: { palette: 'catppuccin', colours: 'mocha green-sapphire' },
  openlate: { palette: 'tokyo-night', colours: 'magenta-orange' },
  magma: { palette: 'kanagawa', colours: 'yellow-red' },
  lido: { palette: 'catppuccin', colours: 'latte green-sapphire' },
  funnies: { palette: 'solarized', colours: 'light blue-magenta' },
  blip: { palette: 'gotham', colours: 'cyan-white' },
  milkyway: { palette: 'ayu', colours: 'blue-purple' },
  snowday: { palette: 'nord', colours: 'frost' },
  bside: { palette: 'rose-pine', colours: 'moon gold-love' },
  highrise: { palette: 'tokyo-night', colours: 'teal-blue' },
  vlookup: { palette: 'catppuccin', colours: 'latte blue-pink' },
  p100: { palette: 'greyscale', colours: 'white' },
  harmonics: { palette: 'greyscale', colours: 'white' },
  polygraph: { palette: 'greyscale', colours: 'white' },
  nosta: { palette: 'ayu', colours: 'blue-purple' },
  camino: { palette: 'ayu', colours: 'blue-purple' },
  struggler: { palette: 'rose-pine', colours: 'moon iris-love' },
  lighthole: { palette: 'gotham', colours: 'cyan-red' },
  dmg: { palette: 'kanagawa', colours: 'white' },
  heatgraph: { palette: 'everforest', colours: 'aqua-yellow' },
  mirrorhole: { palette: 'nord', colours: 'frost-aurora' },
  fizzy: { palette: 'nord', colours: 'frost' },
  ttyworld: { palette: 'gruvbox', colours: 'blue-yellow' },
  bart: { palette: 'everforest', colours: 'green-red' },
  helltube: { palette: 'dracula', colours: 'yellow-red' },
  sub: { palette: 'solarized', colours: 'light yellow-red' },
  cathode: { palette: 'greyscale', colours: 'white-grey' },
  pulse: { palette: 'everforest', colours: 'aqua-yellow' },
  tower: { palette: 'ayu', colours: 'mirage yellow-red' },
  bold: { palette: 'greyscale', colours: 'white-grey' },
  moshtext: { palette: 'greyscale', colours: 'white' },
  spacedots: { palette: 'tokyo-night', colours: 'blue-red' },
  '3ddvd': { palette: 'one-dark', colours: 'blue-purple' },
  saver: { palette: 'one-dark', colours: 'blue-purple' },
  og: { palette: 'ayu', colours: 'yellow-red' },
  walldots: { palette: 'tokyo-night', colours: 'teal-blue' },
  floob: { palette: 'solarized', colours: 'dark blue-green' },
  runner: { palette: 'gotham', colours: 'white' },
  spacecam: { palette: 'everforest', colours: 'blue-purple' },
  tspin: { palette: 'one-dark', colours: 'cyan-green' },
  elevate: { palette: 'catppuccin', colours: 'mocha blue-pink' },
  woims: { palette: 'dracula', colours: 'cyan-pink' },
  obi: { palette: 'tokyo-night', colours: 'white' },
  flashy: { palette: 'gotham', colours: 'blue-green' },
  bathtime: { palette: 'catppuccin', colours: 'latte mauve-peach' },
  bliss: { palette: 'solarized', colours: 'light blue-green' },
  dunes: { palette: 'rose-pine', colours: 'moon gold-love' },
  vapor: { palette: 'solarized', colours: 'light blue-magenta' },
  moon: { palette: 'greyscale', colours: 'grey-white' },
  snare: { palette: 'tokyo-night', colours: 'teal-blue' },
  motocross: { palette: 'solarized', colours: 'light blue-magenta' },
  northpole: { palette: 'nord', colours: 'frost' },
  hellscape: { palette: 'gruvbox', colours: 'yellow-red' },
  highway: { palette: 'tokyo-night', colours: 'teal-blue' },
};
// How each preset is laid out for the camera: as the sleeve, or open, showing `framing`
// of the scene's height at the point its front view looks at (`target`, where it has its own).
// A preset whose shape brings a layout of its own needs none here. `back` is for a preset
// that may be put on over any shape: how many times as much of the scene its front view
// shows of a shape that brings its own layout, so a wide lens stands back from those too.
// `view` is where a preset stands the camera, whatever its layout, while its own shape is
// on: `position` and `target` in the world, as a link's view gives them.
const SLEEVE = { sleeve: true };
const OPEN = { sleeve: false, framing: 12.7 };
const CLOSE = { sleeve: false, framing: 17.7, target: [0, 2.53, -7.05] };
export const LAYOUTS = {
  division: SLEEVE,
  immersive: OPEN,
  closeup: { ...CLOSE, back: 1.17 },
  sheet: { sleeve: false, framing: 15.75, target: [0, 3, -7] },
  '4am': { sleeve: false, framing: 10, target: [0, 2.5, -6] },
  llama: { sleeve: false, framing: 12.7 },
  diorama: { sleeve: false, framing: 9, target: [0, 2, -4.5] },
  sumi: { sleeve: false, framing: 9.5, target: [0, 2.5, -5.5] },
  ttyl: { sleeve: false, framing: 12.7 },
  redpill: { sleeve: false, framing: 12.7 },
  openlate: { sleeve: false, framing: 8, target: [0, 2, -2] },
  magma: { sleeve: false, framing: 11.5 },
  lido: { sleeve: false, framing: 11, target: [0, 2, -5] },
  funnies: { sleeve: false, framing: 11, target: [0, 2, -5] },
  vlookup: { sleeve: false, framing: 14.8, target: [0, 3.47, -2.5] },
  p100: { sleeve: false, framing: 9, target: [0, 2.5, -6] },
  polygraph: { sleeve: false, framing: 12.7 },
  nosta: { ...OPEN, view: { position: [10.78, 2.64, 14.66], target: [-0.74, 0.24, -5] } },
  camino: { ...CLOSE, view: { position: [-0.59, 2.55, 5.03], target: [0, 2, -5] } },
  struggler: { ...OPEN, view: { position: [-0.06, 12.74, 12.35], target: [-0.01, 0.09, -8.35] } },
  lighthole: { ...OPEN, view: { position: [-0.22, 2.28, 8.98], target: [-0.01, 2.28, -7.5] } },
  dmg: { ...SLEEVE, view: { position: [-10.92, 3.6, 15.93], target: [1.08, 1.27, -2.8] } },
  heatgraph: { ...OPEN, view: { position: [2.09, 4.23, 12.56], target: [-0.88, 2.57, -7.17] } },
  mirrorhole: { ...OPEN, view: { position: [-0.56, 2.49, 12.77], target: [-0.85, 2.24, -7.5] } },
  fizzy: { ...OPEN, view: { position: [3.57, 2.8, 12.83], target: [-0.67, 2.1, -6.8] } },
  ttyworld: { ...SLEEVE },
  bart: { ...OPEN, view: { position: [-9.02, 5.28, 12.12], target: [-0.29, -0.27, -4.55] } },
  helltube: { ...CLOSE, view: { position: [3.98, 3.91, 5.12], target: [0, 4.5, -9] } },
  sub: { ...CLOSE, view: { position: [0, 8.02, -0.78], target: [0, 4.8, -8] } },
  cathode: { ...OPEN, view: { position: [0, 4.5, 26.19], target: [0, 4.5, -9] } },
  pulse: { ...SLEEVE, view: { position: [-12.73, 5.13, 9.13], target: [-0.83, 1.57, -13.5] } },
  tower: { ...CLOSE, view: { position: [-6.49, 2.02, 9.64], target: [-0.32, 3.97, -0.77] } },
  bold: { ...SLEEVE, view: { position: [0, 4.5, 16.19], target: [0, 4.5, -9] } },
  moshtext: { ...CLOSE, view: { position: [1.21, 3.2, 4.81], target: [0.59, 0.66, -3.8] } },
  spacedots: { ...OPEN, view: { position: [-4.6, 2.72, 7.34], target: [2.89, 2.02, -8.41] } },
  '3ddvd': { ...OPEN, view: { position: [13.12, -2.55, 24.91], target: [1.51, 0.02, 0] } },
  saver: { ...CLOSE, view: { position: [8.95, 7.88, 1.33], target: [0.05, 1.71, -0.78] } },
  og: { ...OPEN, view: { position: [0.81, 4.33, 8.52], target: [0.4, 2.24, -7.26] } },
  walldots: { ...SLEEVE, view: { position: [0.92, 3.49, 17.13], target: [0, 0.6, -5] } },
  floob: { ...SLEEVE, view: { position: [3.37, 3.1, 4.55], target: [-1.01, -0.2, -6.66] } },
  runner: { ...CLOSE, view: { position: [-0.33, 2.2, 3.81], target: [0.23, 2.55, -6.15] } },
  spacecam: { ...CLOSE, view: { position: [5.74, 5.4, 5.92], target: [1.77, 2.8, -5.3] } },
  tspin: { ...SLEEVE, view: { position: [13.75, 13.46, 19.1], target: [-1.54, -2.64, -6.51] } },
  elevate: { ...OPEN, view: { position: [-0.42, 2.27, 18.3], target: [-1.11, 1.4, -6.59] } },
  woims: { ...CLOSE, view: { position: [-8.09, 9.68, -9.24], target: [2.42, 4.86, -7] } },
  obi: { ...OPEN },
  flashy: { ...OPEN, view: { position: [-1.5, 0.19, 5.2], target: [2, -0.01, -5.22] } },
  bathtime: { sleeve: false, framing: 12.7 },
  bliss: { sleeve: false, framing: 12.7 },
  dunes: { sleeve: false, framing: 12.7 },
  vapor: { sleeve: false, framing: 12.7 },
  moon: { sleeve: false, framing: 12.7 },
  snare: { sleeve: false, framing: 12.7 },
  motocross: { sleeve: false, framing: 12.7 },
  northpole: { sleeve: false, framing: 12.7 },
  hellscape: { sleeve: false, framing: 12.7 },
  highway: { sleeve: false, framing: 23, view: { position: [0.18, 8.58, 23.29], target: [0.03, 2.25, -6.13] } },
};

const BY_NAME = new Map(SETTINGS.map((s) => [s.name, s]));

// Every setting's default under `preset` and `palette`. Without a palette, the preset's
// own or the opening one. A palette comes with its first gradient, unless it is the
// preset's own and the preset names another.
export function defaults(preset = OPENING_PRESET, palette = PRESET_COLOURS[preset]?.palette ?? OPENING_PALETTE) {
  const base = Object.fromEntries(SETTINGS.map((s) => [s.name, s.default]));
  const shaped = preset in PRESET_VALUES ? { ...base, ...PRESET_VALUES[preset], preset } : base;
  const own = PRESET_COLOURS[preset];
  const colours = own?.palette === palette && own.colours ? own.colours : findPalette(palette).gradients[0].name;
  return { ...shaped, palette, colours };
}

// The settings a scene can limit, each with the slot it picks from and the scene's list
// for it.
const LIMITED = {
  shape: ['shape', 'shapes'],
  line: ['line', 'lines'],
  backdrop: ['backdrop', 'backdrops'],
  filter: ['filter', 'filters'],
  filter2: ['filter', 'filters'],
};

// What the scene in `values` takes for the setting `name`, in the scene's order and only
// what there is: null where it takes anything (no scene, or no list of its own for it, or
// a setting no scene limits). A filter can always be left off, so its list starts with none;
// one that needs the ridge's lines on a plain ground (`scene: false`) is taken by no scene,
// and what is left is in the order the setting offers it in.
export function allowed(values, name) {
  if (!Object.hasOwn(LIMITED, name)) return null;
  const scene = listedAs('scene', values.scene);
  const [slot, list] = LIMITED[name];
  if (scene.name === 'none') return null;
  const fits = LISTED[slot].filter((entry) => entry.scene !== false).map((entry) => entry.name);
  if (!scene[list]) {
    if (fits.length === LISTED[slot].length) return null;
    return SETTINGS.find((s) => s.name === name).choices.filter((n) => fits.includes(n));
  }
  const names = scene[list].filter((n) => fits.includes(n));
  return slot === 'filter' ? ['none', ...names.filter((n) => n !== 'none')] : names;
}

// Whether the setting `name` makes any difference to the look in `values`. An object is
// out of use unless the scene takes it and the shape on has what it needs (faces, for an
// object that needs a surface); the backdrop is, in a scene with no sky of its own. What is
// out of use keeps its value, for when it is in use again.
export function inUse(values, name) {
  const scene = listedAs('scene', values.scene);
  if (OBJECTS.includes(name)) {
    if (!scene.objects?.includes(name)) return false;
    const object = listedAs('object', name);
    return object.needs !== 'surface' || Boolean(listedAs('shape', values.shape).faces);
  }
  if (name === 'backdrop') return scene.name === 'none' || Boolean(scene.backdrops) || scene.sky === 'screen';
  return true;
}

// A copy of `values` with everything the scene limits moved to the first it takes, where
// what is on is not among them.
export function fitted(values) {
  const out = { ...values };
  for (const name of Object.keys(LIMITED)) {
    const list = allowed(values, name);
    if (list?.length && !list.includes(out[name])) out[name] = list[0];
  }
  return out;
}

const decimals = (step) => (String(step).split('.')[1] ?? '').length;

function writeValue(s, v) {
  if (s.kind === 'number') return Number(v).toFixed(decimals(s.step));
  return String(v);
}

// Fragment text without the `#`: the preset unless it is the opening one, the palette
// unless it is the one the preset comes with,
// the settings that differ from their defaults under those two, then the camera view.
export function encode(values, view) {
  const parts = [];
  const preset = values.preset ?? OPENING_PRESET;
  const base = defaults(preset, values.palette ?? defaults(preset).palette);
  const opening = { preset: OPENING_PRESET, palette: defaults(preset).palette };
  for (const s of SETTINGS) {
    const v = values[s.name];
    if (v === undefined) continue;
    if (v === (s.name in opening ? opening[s.name] : base[s.name])) continue;
    // A space is written as `+`, which reads better in a link than `%20`.
    parts.push(`${s.name}=${encodeURIComponent(writeValue(s, v)).replace(/%20/g, '+')}`);
  }
  if (view) {
    // A value a hair below zero would otherwise read "-0.00".
    const six = [...view.position, ...view.target].map((n) => n.toFixed(2).replace(/^-(0\.00)$/, '$1'));
    parts.push(`view=${six.join(',')}`);
  }
  return parts.join('&');
}

// A look as text, to keep or to hand to someone: what a link to it carries after its `#`.
// The opening look, which a link leaves unsaid, is spelled out, so there is always
// something to copy.
export function writeLook(values, view) {
  return encode(values, view) || `preset=${OPENING_PRESET}`;
}

// The look written in `text`, which may be a whole link to one: what decode() makes of
// it, or null where it names no setting and no view.
export function readLook(text) {
  if (typeof text !== 'string') return null;
  const written = text.trim();
  const look = decode(written.slice(written.indexOf('#') + 1));
  return Object.keys(look.values).length > 0 || look.view ? look : null;
}

// Unambiguous, so a long run of digits cannot make matching slow.
const NUMBER = /^[+-]?(\d+(\.\d*)?|\.\d+)(e[+-]?\d+)?$/i;
const MAX_FRAGMENT = 2000;
const VIEW_LIMIT = 1000;

function parseNumber(text) {
  if (!NUMBER.test(text)) return null;
  const n = Number(text);
  return Number.isFinite(n) ? n : null;
}

function parseView(text) {
  const parts = text.split(',');
  if (parts.length !== 6) return null;
  const nums = parts.map(parseNumber);
  if (nums.some((n) => n === null || Math.abs(n) > VIEW_LIMIT)) return null;
  return { position: nums.slice(0, 3), target: nums.slice(3) };
}

function safeDecode(text) {
  try {
    return decodeURIComponent(text.replace(/\+/g, ' '));
  } catch {
    return null;
  }
}

// Choices that go by another name now, so that links written with the old one still open.
const RENAMED = { preset: { inyoface: 'closeup' } };
// Line styles that are shapes now: a link that names one gets the shape, whatever shape it
// names, and the plain line.
const TO_SHAPE = ['traces'];
// Backdrops that are filters now, or were split into a backdrop and a filter: a link that
// names one gets its filter in the first filter slot left empty (if neither is, it goes
// without), and the backdrop named here, or the plain one.
const TO_FILTER = {
  flurry: { filter: 'flurry' },
  storm: { filter: 'storm' },
  deepend: { filter: 'deepend' },
  pane: { backdrop: 'cityglow', filter: 'windowpane' },
};

// Never throws; returns only known settings with in-range values, and a view or null.
export function decode(fragment) {
  const values = {};
  let view = null;
  let moved = null;
  let shaped = null;
  const text = typeof fragment === 'string' && fragment.length <= MAX_FRAGMENT ? fragment : '';
  for (const part of text.split('&')) {
    const eq = part.indexOf('=');
    if (eq < 0) continue;
    const name = safeDecode(part.slice(0, eq));
    const written = safeDecode(part.slice(eq + 1));
    if (name === null || written === null) continue;
    if (name === 'backdrop' && Object.hasOwn(TO_FILTER, written)) {
      moved = TO_FILTER[written];
      values.backdrop = moved.backdrop ?? BY_NAME.get('backdrop').default;
      continue;
    }
    if (name === 'line' && TO_SHAPE.includes(written)) {
      shaped = written;
      continue;
    }
    const raw = RENAMED[name]?.[written] ?? written;
    if (name === 'view') {
      view = parseView(raw);
      continue;
    }
    const s = BY_NAME.get(name);
    if (!s) continue;
    if (s.kind === 'number') {
      const n = parseNumber(raw);
      if (n !== null) values[name] = Math.min(s.max, Math.max(s.min, n));
    } else if (s.kind === 'boolean') {
      if (raw === 'true' || raw === 'false') values[name] = raw === 'true';
    } else if (s.choices?.includes(raw) || (name === 'preset' && UNLISTED.includes(raw))) {
      values[name] = raw;
    } else if (s.choicesFor) {
      values[name] = raw; // checked against the palette below
    }
  }
  if (shaped) values.shape = shaped;
  if (moved) {
    // A slot is empty where the link, or else the preset, leaves it at none.
    const preset = defaults(values.preset);
    const slots = ['filter', 'filter2'];
    const empty = slots.find((slot) => (values[slot] ?? preset[slot]) === 'none');
    if (empty && !slots.some((slot) => (values[slot] ?? preset[slot]) === moved.filter)) values[empty] = moved.filter;
  }
  if ('colours' in values) {
    const palette = values.palette ?? defaults(values.preset).palette;
    if (!BY_NAME.get('colours').choicesFor(palette).includes(values.colours)) delete values.colours;
  }
  // Likewise what the scene, the link's own or else the preset's, does not take.
  const limits = { scene: values.scene ?? defaults(values.preset).scene };
  for (const name of Object.keys(LIMITED)) {
    const list = allowed(limits, name);
    if (name in values && list && !list.includes(values[name])) delete values[name];
  }
  return { values, view };
}
