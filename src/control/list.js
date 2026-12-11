// The control list: every key, what a controller does before anything is tied to it, every
// OSC address, and the name and range of every setting a message can move. The page shows
// it as a sheet beside the options, which can be printed, each release carries it as a
// PDF, and the README carries the same list.
import { SETTINGS } from '../settings.js';
import { ACTIONS, PAD_SLOTS } from './targets.js';
import { FIRST_PAD } from './midi.js';

export const KEYS = [
  ['1 to 9, 0', 'the bank’s slots one to ten'],
  ['shift + 1 to 9, 0', 'keeps the look in that slot'],
  ['left, right', 'the bank’s previous and next slot (also [ and ])'],
  ['up, down', 'the previous and next choice in the list last picked in the options: the presets, until another is picked'],
  ['R', 'a random look; with shift, back one'],
  ['A', 'auto on and off'],
  ['T', 'the next palette'],
  ['G', 'the next colours'],
  ['V', 'the camera back to the front'],
  ['X', 'blackout'],
  ['Z', 'freeze'],
  ['M', 'tap the tempo; with shift, back to the beat in the music'],
  ['F', 'full screen'],
  ['shift + F', 'clear screen; esc leaves'],
  ['P', 'the options'],
  ['Q', 'pause on silence'],
  ['S', 'start or stop listening'],
  ['I', 'choose the sound input'],
  ['O', 'open music files'],
  ['shift + O', 'output mode with its control desk, and back: in the desktop app on a Mac or Windows (also cmd or ctrl + shift + O)'],
  ['B, N', 'the previous and next file'],
  ['shift + left, right', 'back and forward ten seconds in a file'],
  ...(typeof __PULSR_TAKES__ !== 'undefined' && __PULSR_TAKES__
    ? [
        ['C', 'record a take of the next sound file, from its start to its end; again to cancel'],
        ['shift + C', 'portrait: the picture at 1080 × 1920, for a phone video'],
      ]
    : []),
  ['D', 'diagnostics'],
];

export const MIDI = [
  [`notes ${FIRST_PAD} to ${FIRST_PAD + PAD_SLOTS - 1}`, `the bank’s slots 1 to ${PAD_SLOTS}, on any channel`],
  [`program change 0 to ${PAD_SLOTS - 1}`, `the bank’s slots 1 to ${PAD_SLOTS}`],
  ['any other pad, key or button', 'whatever it is tied to with learn: an action, a slot, or a switch or list to step through'],
  ['any knob or fader', 'the slider or list it is tied to with learn, moved through its whole range'],
];

// What learn can tie a pad, a key or a button to, besides the slots and the settings.
export const TIES = Object.values(ACTIONS);

// Each address with the arguments it takes and what it does. `try` is a message that the
// address must answer to, as [address, ...arguments].
export const OSC = [
  { address: '/pulsr/roll', does: 'a random look', try: ['/pulsr/roll'] },
  { address: '/pulsr/back', does: 'back one look', try: ['/pulsr/back'] },
  { address: '/pulsr/slot', takes: '<n>', does: 'the bank’s slot n', try: ['/pulsr/slot', 3] },
  { address: '/pulsr/slot/<n>', does: 'the same, for a button that cannot send a number of its own', try: ['/pulsr/slot/3'] },
  { address: '/pulsr/slot/next', does: 'the bank’s next slot', try: ['/pulsr/slot/next'] },
  { address: '/pulsr/slot/previous', does: 'the bank’s previous slot', try: ['/pulsr/slot/previous'] },
  { address: '/pulsr/save', takes: '<n>', does: 'keeps the look in slot n', try: ['/pulsr/save', 3] },
  { address: '/pulsr/preset', takes: '<name>', does: 'a preset by name', try: ['/pulsr/preset', 'sumi'] },
  { address: '/pulsr/preset/next', does: 'the next preset', try: ['/pulsr/preset/next'] },
  { address: '/pulsr/preset/previous', does: 'the previous preset', try: ['/pulsr/preset/previous'] },
  { address: '/pulsr/palette', takes: '[<name>]', does: 'a palette by name, or the next one', try: ['/pulsr/palette'] },
  { address: '/pulsr/colours', takes: '[<name>]', does: 'the palette’s colours by name, or the next', try: ['/pulsr/colours'] },
  { address: '/pulsr/view/reset', does: 'the camera back to the front', try: ['/pulsr/view/reset'] },
  { address: '/pulsr/blackout', takes: '[0 or 1]', does: 'off or on; with nothing, the other of the two', try: ['/pulsr/blackout', 1] },
  { address: '/pulsr/freeze', takes: '[0 or 1]', does: 'the same, for freeze', try: ['/pulsr/freeze'] },
  { address: '/pulsr/auto', takes: '[0 or 1]', does: 'the same, for auto', try: ['/pulsr/auto', 0] },
  { address: '/pulsr/clear', takes: '[0 or 1]', does: 'the same, for clear screen', try: ['/pulsr/clear', 1] },
  { address: '/pulsr/tap', does: 'a tap of the tempo: from the second, beats keep the taps’ pace', try: ['/pulsr/tap'] },
  { address: '/pulsr/tap/off', does: 'back to the beat in the music', try: ['/pulsr/tap/off'] },
  { address: '/pulsr/set/<setting>', takes: '<value>', does: 'a setting to a value of its own, as listed below', try: ['/pulsr/set/speed', 30] },
  { address: '/pulsr/knob/<setting>', takes: '<0 to 1>', does: 'a setting to a point along its range or its list', try: ['/pulsr/knob/speed', 0.5] },
  { address: '/pulsr/look', takes: '<text>', does: 'a whole look, as “copy look” writes it', try: ['/pulsr/look', 'preset=sumi'] },
];

// How values are sent, whatever the address.
export const OSC_NOTES = [
  'A button that sends 1 going down and 0 coming up works as it is: the 0 is ignored where an address only does something.',
  'Numbers can be whole or decimal. Names are sent as text.',
];

// The settings a message or a knob can move: { name, label, takes }, `takes` being the
// range of a slider, the two values of a switch, or the choices of a list.
export function settingRows() {
  return SETTINGS.filter((s) => !s.name.startsWith('demo')).map((s) => ({
    name: s.name,
    label: s.label,
    takes: s.kind === 'number' ? `${s.min} to ${s.max}`
      : s.kind === 'boolean' ? '0 or 1'
        : s.choices ? s.choices.join(', ') : 'a name from the colours list of the palette that is on',
  }));
}

// Text as it is written into markup.
const plain = (text) => String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

// A table of [what is pressed or sent, what it does], the first of each in the code face.
const table = (rows) => `<table>${rows.map(([first, second]) => `<tr><th scope="row"><code>${plain(first)}</code></th><td>${plain(second)}</td></tr>`).join('')}</table>`;
const lines = (texts) => texts.map((text) => `<p>${plain(text)}</p>`).join('');

// The whole list as markup, the same on the page's sheet and on paper. `osc` says whether
// the OSC addresses and the settings they name are part of it, `where` is the line on
// where messages are to be sent (the page fills it in again as that changes), `version`
// is the pulsr the list belongs to, and `buttons` are what the sheet's heading offers.
export function listMarkup({ osc = true, where = '', version = '', buttons = [] } = {}) {
  const parts = [
    `<header><h2>control list</h2><span>${buttons.map((name) => `<button class="link" data-does="${plain(name)}">${plain(name)}</button>`).join('')}</span></header>`,
    '<h3>keys</h3>',
    table(KEYS),
    '<h3>midi</h3>',
    lines(['“connect midi” in the options starts listening. Before anything is tied:']),
    table(MIDI),
    lines([`Learn ties a pad, a key or a button to any of: ${TIES.join(', ')}; to a slot; or to any setting. It ties a knob or a fader to any slider or list.`]),
  ];
  if (osc) {
    parts.push(
      '<h3>osc</h3>',
      `<p class="where">${plain(where)}</p>`,
      lines(['The sender has to be on the same network. The first time, the computer’s firewall may ask whether pulsr may accept incoming connections: until it is allowed, only this computer gets through.']),
      table(OSC.map((entry) => [entry.takes ? `${entry.address} ${entry.takes}` : entry.address, entry.does])),
      lines(OSC_NOTES),
      '<h3>settings, for /pulsr/set and /pulsr/knob</h3>',
      table(settingRows().map((s) => [s.name, s.label === s.name ? s.takes : `${s.label}: ${s.takes}`])),
    );
  }
  if (version) parts.push(`<footer>pulsr ${plain(version)}</footer>`);
  return parts.join('');
}

