// A look at random. Most often it is put together, for stumbling on combinations no
// preset has: one of the plain presets to stand the ridge up in, now and then a scene and
// what is in it, an entry for each of the look's slots, a set of colours, and the three
// main sliders moved a little; how the ridge answers the music is left as it is. Now and
// then it is instead one of the presets that are a whole look, just as it is, with at most
// one filter added. A wild roll is always put together, and goes further: any entry in any
// slot, every slider of the shape, the depth and the camera anywhere in its range, and the
// camera sent off somewhere of its own.
import { LISTED } from './looks/manifest.js';
import { PALETTES } from './palettes.js';
import { FLAT_PRESETS, FLOWS, OBJECTS, SCENE_LINES, SCENE_PRESETS, SETTINGS, allowed, defaults } from './settings.js';

// What a roll sets, in the order to set it: the preset comes before what is changed from
// it, the scene before what it limits, a palette before its colours, and the objects last.
export const ROLLED = ['preset', 'scene', 'shape', 'line', 'tint', 'backdrop', 'filter', 'filter2', 'palette', 'colours', 'peak', 'speed', 'rows', ...OBJECTS];

// The sliders a wild roll moves as well: the rest of the shape, the depth and the lens.
const STRAYED = SETTINGS.filter((s) => s.kind === 'number' && ['shape', 'depth', 'camera'].includes(s.folder)).map((s) => s.name);
// The most a roll takes a slider to, where that is short of the slider's own: a span past 1
// makes the rows wider, which no roll does, and no roll makes the ridge deeper than this
// many rows, which every look is quick enough to draw. Nor does one set the rows further
// apart than this, which only a look made for it stands.
export const ROLL_MOST = { span: 1, rows: 120, spacing: 0.6 };
// What a wild roll sets, in the order to set it.
export const ROLLED_WILD = [...ROLLED, 'flow', 'rising', ...STRAYED];

// What a roll can be told to leave as it is, and the settings each of those covers.
export const LOCKS = {
  colours: ['palette', 'colours'],
  scene: ['scene'],
  // The shape and how it is drawn: the height and the sliders of the options' shape folder.
  shape: ['shape', 'peak', ...SETTINGS.filter((s) => s.folder === 'shape').map((s) => s.name)],
  line: ['line'],
  tint: ['tint'],
  backdrop: ['backdrop'],
  filters: ['filter', 'filter2'],
  objects: OBJECTS,
};

// The settings held still by `locked`, a list of names from LOCKS.
export function lockedNames(locked = []) {
  return new Set(locked.flatMap((name) => (Object.hasOwn(LOCKS, name) ? LOCKS[name] : [])));
}

// The presets a roll starts from: the three that are a way of laying the rows out and
// looking at them, with no look of their own. Each brings its camera and its spacing.
// A roll takes the first this often and either of the others the rest of the time; a
// wild one takes any of the three.
const STAGINGS = ['immersive', 'closeup', 'division'];
const STAGED = 0.75;

// The share of plain rolls that are a 2D preset as it is (any but the three above), and
// of those that are a 3D one; the rest are put together. Such a roll adds a filter this
// often, where the preset leaves room for one: a first one where it has none, or else a
// light second one where it has only one.
const AS_IS = { flat: 0.3, scenic: 0.1 };
const WHOLE_FLAT = FLAT_PRESETS.filter((name) => !STAGINGS.includes(name));
const FILTERED = 0.5;

// The shapes that keep the ridge a plain run of rows or one simple figure, and the share
// of rolls that take one of them; the rest take one of the stranger shapes. With twice as
// many usual shapes as strange ones, two rolls in three make every shape about as likely
// as any other; a smaller share brings the strange ones up more often.
const USUAL = ['barrel', 'canyon', 'flat', 'galaxy', 'hallway', 'joyride', 'puddle', 'radar', 'rollup', 'sandwich', 'smallworld', 'twirl', 'vinyl', 'wormhole'];
const USUALLY = 0.67;

// The share of rolls that land in a scene rather than none, and of wild rolls; and how
// often each object a scene takes is in it, unless its entry gives a `chance` of its own.
const SCENIC = 0.2;
const SCENIC_WILD = 0.5;
const PRESENT = 0.5;

// Entries made for one preset, which need the rest of that preset's look to make sense.
const KEPT_OUT = { shape: ['traces'], backdrop: ['spreadsheet', 'channels'], filter: ['plotarea', 'teletext'] };
// The share of rolls that leave a slot at its first, plain entry. A roll then changes a
// few things about the picture rather than all of them at once.
const PLAIN = { tint: 0.25, backdrop: 0.4, filter: 0.5 };
// The filters light enough to go over another one. A second filter is rolled this often,
// from these alone, and only over a first.
export const FINISHES = ['glowup', 'vignette', 'fringe', 'telly', 'tiltshift', 'solarise', 'spot'];
const FINISHED = 0.25;
// The sliders a roll moves, each to somewhere between these two shares of the value the
// rolled preset gives it, so a roll stays near what the preset was tuned to. The height
// hardly moves, the speed leans slower, and the depth goes from half to half as much again.
const SWINGS = { peak: [0.85, 1.25], speed: [0.4, 1.2], rows: [0.5, 1.5] };
// How often a wild roll turns the rows to come at the camera.
const TOWARDS = 1 / 3;
// Where a wild roll may send the camera: turned up to this share of the way to either
// side its layout allows, in closer or further out by up to this factor, and looking at a
// point up to this far to the side of and above or below the layout's own.
const TURN = 0.7;
const ZOOM = 1.6;
const PAN = [3, 1.5];

const BY_NAME = new Map(SETTINGS.map((s) => [s.name, s]));
const pick = (list, random) => list[Math.min(list.length - 1, Math.floor(random() * list.length))];
// A number from -1 up to 1.
const either = (random) => random() * 2 - 1;

// The names `slot` is rolled from: its plain first entry, and the others a roll may land
// on, less any in `left`.
function entries(slot, left = []) {
  const [plain, ...others] = LISTED[slot].map((entry) => entry.name).filter((name) => !KEPT_OUT[slot]?.includes(name) && !left.includes(name));
  return { plain, others };
}

// An entry for `slot`. `list` is what the scene takes for it, or null where it takes
// anything; within a list the plain entry keeps its share, where the list has it.
function rollSlot(slot, random, wild, list = null, left = []) {
  const { plain, others } = entries(slot, left);
  if (list) {
    const names = [plain, ...others].filter((name) => list.includes(name));
    if (!names.length) return list[0];
    const rest = names.filter((name) => name !== plain);
    if (!wild && slot in PLAIN && names.includes(plain) && rest.length) return random() < PLAIN[slot] ? plain : pick(rest, random);
    return pick(names, random);
  }
  if (!wild && slot === 'shape') {
    const usual = random() < USUALLY;
    return pick([plain, ...others].filter((name) => USUAL.includes(name) === usual), random);
  }
  if (!wild && slot in PLAIN) return random() < PLAIN[slot] ? plain : pick(others, random);
  return pick([plain, ...others], random);
}

// `value` on one of the slider's own steps and within its range.
function onStep({ min, max, step }, value) {
  const places = (String(step).split('.')[1] ?? '').length;
  return Math.min(max, Math.max(min, Number((Math.round(value / step) * step).toFixed(places))));
}

// A value for the slider `name` near `from`, within the slider's swing.
function swung(name, from, random) {
  const [low, high] = SWINGS[name];
  return onStep(BY_NAME.get(name), Math.min(from * (low + random() * (high - low)), ROLL_MOST[name] ?? Infinity));
}

// A value for the slider `name` anywhere in its range: some of the way from `from` to a
// point picked evenly along the slider, most often the smaller part of the way. Every
// value can come up, and a roll of many sliders still leaves most of them near where the
// preset had them.
function strayed(name, from, random) {
  const s = BY_NAME.get(name);
  const most = Math.min(s.max, ROLL_MOST[name] ?? s.max);
  const towards = s.min + random() * (most - s.min);
  return onStep(s, Math.min(from, most) + (towards - Math.min(from, most)) * random() ** 2);
}

// The settings a scene must fit, where they are held, for a roll to land in it.
const FITS = ['shape', 'line', 'filter', 'filter2', 'backdrop'];

// The scene to roll: the held one, or now and then one of those that every held setting
// fits, and otherwise none. With `flat`, only a scene that is itself flat, unless one is held.
function rollScene(random, wild, held, flat) {
  if (Object.hasOwn(held, 'scene')) return held.scene;
  const [none, ...scenes] = LISTED.scene.filter((entry) => !flat || entry.flat || entry.name === 'none').map((entry) => entry.name);
  if (random() >= (wild ? SCENIC_WILD : SCENIC)) return none;
  const fits = scenes.filter((scene) => FITS.every((name) => {
    if (!Object.hasOwn(held, name)) return true;
    const list = allowed({ scene }, name);
    return !list || list.includes(held[name]);
  }));
  return fits.length ? pick(fits, random) : none;
}

// How many of each object there are: for each the scene takes, none or, as often as not
// (or as often as its entry's `chance` says), from one up to its most; none of any other.
function rollObjects(scene, random) {
  const takes = LISTED.scene.find((entry) => entry.name === scene)?.objects ?? [];
  return Object.fromEntries(LISTED.object.map(({ name, most, chance = PRESENT }) => {
    if (!takes.includes(name) || random() >= chance) return [name, 0];
    return [name, pick(Array.from({ length: most }, (_, i) => i + 1), random)];
  }));
}

// The presets of `list` that every held setting fits: the held scene is the preset's
// own, and a held slot is one the preset's scene takes.
function presetsFitting(list, held) {
  return list.filter((preset) => {
    const { scene } = defaults(preset);
    if (Object.hasOwn(held, 'scene') && held.scene !== scene) return false;
    return FITS.every((name) => {
      if (!Object.hasOwn(held, name)) return true;
      const list = allowed({ scene }, name);
      return !list || list.includes(held[name]);
    });
  });
}

// Every setting as `preset` has it, its own colours included, with what is held as it
// is and now and then a filter added where the preset leaves room for one.
function rollPreset(preset, random, held) {
  const look = { ...defaults(preset), ...held };
  if (random() >= FILTERED || Object.hasOwn(held, 'filter')) return look;
  const { plain: none, others } = entries('filter');
  const firsts = allowed({ scene: look.scene }, 'filter');
  const seconds = allowed({ scene: look.scene }, 'filter2');
  if (look.filter === none) {
    const names = others.filter((name) => !firsts || firsts.includes(name));
    if (names.length) look.filter = pick(names, random);
  } else if (look.filter2 === none) {
    const names = FINISHES.filter((name) => name !== look.filter && (!seconds || seconds.includes(name)));
    if (names.length) look.filter2 = pick(names, random);
  }
  return look;
}

// A roll. A look put together has a value for each name in ROLLED, or with `wild` for each
// in ROLLED_WILD. A preset as it is has one for every setting and is marked `whole`: it
// is to be put on as it is, music reactivity and all. `random` returns a number from 0 up
// to 1, as Math.random does. `held` maps each setting a roll is to leave alone to its value
// now: the scene is one that every held setting fits, and a held scene, slot or object
// comes back as it is, for the rest to be rolled around. With `flat`, a roll never goes
// into a scene that is not held, nor takes one of the scenes' lines that is not.
export function roll(random = Math.random, wild = false, held = {}, { flat = false } = {}) {
  if (!wild) {
    const kind = random();
    const list = kind < AS_IS.scenic ? (flat ? [] : SCENE_PRESETS) : kind < AS_IS.scenic + AS_IS.flat ? WHOLE_FLAT : [];
    const fits = presetsFitting(list, held);
    if (fits.length) return { ...rollPreset(pick(fits, random), random, held), whole: true };
  }
  return assemble(random, wild, held, flat);
}

// A look put together, as `roll` says.
function assemble(random, wild, held, flat) {
  const preset = wild ? pick(STAGINGS, random) : random() < STAGED ? STAGINGS[0] : pick(STAGINGS.slice(1), random);
  const base = defaults(preset);
  const scene = rollScene(random, wild, held, flat);
  const hold = (name, make) => (Object.hasOwn(held, name) ? held[name] : make());
  const [shape, line, tint, backdrop, filter] = ['shape', 'line', 'tint', 'backdrop', 'filter'].map((slot) => (
    // Rolls that keep out of the scenes keep out of the lines they take too (SCENE_LINES).
    hold(slot, () => rollSlot(slot, random, wild, allowed({ scene }, slot), flat && slot === 'line' ? SCENE_LINES : []))
  ));
  const none = entries('filter').plain;
  const seconds = allowed({ scene }, 'filter2');
  const within = (names) => (seconds ? names.filter((name) => seconds.includes(name)) : names);
  const filter2 = hold('filter2', () => {
    if (wild) {
      // Any filter at all over the first, but not the first again.
      const { plain, others } = entries('filter');
      return pick(within([plain, ...others]).filter((name) => name === plain || name !== filter), random);
    }
    if (filter === none || random() >= FINISHED) return none;
    const finishes = within(FINISHES).filter((name) => name !== filter);
    return finishes.length ? pick(finishes, random) : none;
  });
  const palette = pick(PALETTES, random);
  const colours = pick(palette.gradients, random).name;
  const slider = wild ? strayed : swung;
  const [peak, speed, rows] = Object.keys(SWINGS).map((name) => slider(name, base[name], random));
  const objects = rollObjects(scene, random);
  for (const name of OBJECTS) objects[name] = hold(name, () => objects[name]);
  const look = { preset, scene, shape, line, tint, backdrop, filter, filter2, palette: palette.name, colours, peak, speed, rows, ...objects };
  if (!wild) return look;
  look.flow = random() < TOWARDS ? FLOWS[1] : FLOWS[0];
  look.rising = random() < 0.5;
  for (const name of STRAYED) look[name] = strayed(name, base[name], random);
  return look;
}

// Where a wild roll sends the camera, from its layout's front view: `turn` is the share of
// the way round to one side (below zero) or the other, `zoom` what the framing is
// multiplied by, and `pan` how far the point it looks at slides, across and up.
export function rollView(random = Math.random) {
  return {
    turn: either(random) * TURN,
    zoom: ZOOM ** either(random),
    pan: [either(random) * PAN[0], either(random) * PAN[1], 0],
  };
}
