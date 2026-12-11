// What a key, a controller or a message can be tied to, each under a short name:
//   do:<action>   one of the page's actions, as ACTIONS lists them
//   slot:<n>      puts on the bank's slot n
//   set:<setting> moves a setting: a slider along its range, a list through its choices
import { SETTINGS } from '../settings.js';

// The actions, each with what it is called where a person picks one.
export const ACTIONS = {
  roll: 'random look',
  back: 'back one look',
  palette: 'next palette',
  colours: 'next colours',
  'preset next': 'next preset',
  'preset previous': 'previous preset',
  'slot next': 'next slot',
  'slot previous': 'previous slot',
  'view reset': 'reset view',
  blackout: 'blackout',
  freeze: 'freeze',
  auto: 'auto on/off',
  clear: 'clear screen',
  tap: 'tap tempo',
  'tap off': 'beat from the music',
};

// Names an action went by before, which saved ties and senders may still use.
export const OLD_NAMES = { performance: 'clear' };

// The slots a controller's pads reach.
export const PAD_SLOTS = 16;

const BY_NAME = new Map(SETTINGS.map((s) => [s.name, s]));

// Every target with the words for it, in the order a list shows them.
export function targets() {
  return [
    ...Object.entries(ACTIONS).map(([name, label]) => ({ target: `do:${name}`, label })),
    ...Array.from({ length: PAD_SLOTS }, (_, i) => ({ target: `slot:${i + 1}`, label: `slot ${i + 1}` })),
    ...SETTINGS.filter((s) => !s.name.startsWith('demo')).map((s) => ({ target: `set:${s.name}`, label: `${s.kind === 'number' ? 'slider' : 'choice'}: ${s.label}` })),
  ];
}

// A target taken apart: { kind, name }, or null for text that names none.
export function readTarget(target) {
  if (typeof target !== 'string') return null;
  const at = target.indexOf(':');
  const kind = target.slice(0, at);
  const given = target.slice(at + 1);
  const name = kind === 'do' && Object.hasOwn(OLD_NAMES, given) ? OLD_NAMES[given] : given;
  if (kind === 'do' && Object.hasOwn(ACTIONS, name)) return { kind, name };
  if (kind === 'slot' && /^[1-9]\d?$/.test(name)) return { kind, name: Number(name) };
  if (kind === 'set' && BY_NAME.has(name)) return { kind, name };
  return null;
}

// The value of setting `s` that `amount` (0 to 1) along it stands for: a point on a
// slider's own steps, on or off, or one of a list's `choices`.
export function valueAt(s, amount, choices = s.choices) {
  const share = Math.min(1, Math.max(0, Number.isFinite(amount) ? amount : 0));
  if (s.kind === 'boolean') return share >= 0.5;
  if (s.kind === 'number') {
    const places = (String(s.step).split('.')[1] ?? '').length;
    const value = s.min + share * (s.max - s.min);
    return Math.min(s.max, Math.max(s.min, Number((Math.round(value / s.step) * s.step).toFixed(places))));
  }
  return choices[Math.min(choices.length - 1, Math.floor(share * choices.length))];
}
