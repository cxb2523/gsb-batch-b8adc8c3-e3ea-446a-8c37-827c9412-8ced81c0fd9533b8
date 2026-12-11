import { expect, test } from 'vitest';
import { AUTO_DEFAULT, AUTO_LEAD, AUTO_MOST_HELD, createAuto, readAuto } from '../src/auto.js';
import { ACTIONS, readTarget, targets, valueAt } from '../src/control/targets.js';
import { createMapping, createMidi, createPresses, keyOf, readMidi } from '../src/control/midi.js';
import { routeOsc } from '../src/control/osc-route.js';
import { createWaiting } from '../src/control/waiting.js';
import { KEYS, MIDI, OSC, TIES, listMarkup, settingRows } from '../src/control/list.js';
import { readFileSync } from 'node:fs';
import dgram from 'node:dgram';
import { listenOsc, readOsc } from '../desktop/osc.js';
import { LOCKS, ROLLED, ROLLED_WILD, lockedNames } from '../src/roll.js';
import { SETTINGS } from '../src/settings.js';

const setting = (name) => SETTINGS.find((s) => s.name === name);

test('auto comes due every so many seconds of sound', () => {
  const auto = createAuto();
  const turn = { every: 2, unit: 'seconds', beats: 0, heard: true };
  let due = 0;
  for (let i = 0; i < 100; i++) if (auto.tick({ ...turn, dt: 0.25 })) due += 1;
  expect(due).toBe(12);
  // Silence does not use up a turn.
  for (let i = 0; i < 100; i++) expect(auto.tick({ ...turn, dt: 0.1, heard: false })).toBe(false);
});

test('auto counts beats, and not those from before it started counting', () => {
  const auto = createAuto();
  const turn = { every: 4, unit: 'beats', dt: 0.016, heard: true };
  expect(auto.tick({ ...turn, beats: 500 })).toBe(false);
  expect(auto.tick({ ...turn, beats: 503 })).toBe(false);
  expect(auto.tick({ ...turn, beats: 504 })).toBe(true);
  expect(auto.tick({ ...turn, beats: 507 })).toBe(false);
  auto.reset();
  expect(auto.tick({ ...turn, beats: 900 })).toBe(false);
  expect(auto.tick({ ...turn, beats: 903 })).toBe(false);
  expect(auto.tick({ ...turn, beats: 904 })).toBe(true);
});

test('auto says a change is coming a little before it is due', () => {
  const auto = createAuto();
  const turn = { every: 10, unit: 'seconds', beats: 0, heard: true, dt: 0.5 };
  const early = (10 - AUTO_LEAD.seconds) / 0.5;
  for (let i = 0; i < early - 1; i++) auto.tick(turn);
  expect(auto.soon(turn)).toBe(false);
  auto.tick(turn);
  expect(auto.soon(turn)).toBe(true);
  // A change starts the wait again.
  while (!auto.tick(turn));
  expect(auto.soon(turn)).toBe(false);
  // In beats the lead is counted in beats.
  const beat = { every: 16, unit: 'beats', dt: 0.016, heard: true };
  auto.reset();
  auto.tick({ ...beat, beats: 100 });
  auto.tick({ ...beat, beats: 100 + 16 - AUTO_LEAD.beats - 1 });
  expect(auto.soon(beat)).toBe(false);
  auto.tick({ ...beat, beats: 100 + 16 - AUTO_LEAD.beats });
  expect(auto.soon(beat)).toBe(true);
});

test('a change that is due waits for its look, but not for long', () => {
  const auto = createAuto();
  const turn = { every: 2, unit: 'seconds', beats: 0, heard: true, dt: 0.5 };
  for (let i = 0; i < 3; i++) expect(auto.tick({ ...turn, ready: false })).toBe(false);
  // Due now, and held back while the look is not ready.
  expect(auto.tick({ ...turn, ready: false })).toBe(false);
  expect(auto.tick({ ...turn, ready: false })).toBe(false);
  expect(auto.tick({ ...turn, ready: true })).toBe(true);
  // The next turn is counted from the change, not from when it was due.
  for (let i = 0; i < 3; i++) expect(auto.tick(turn)).toBe(false);
  expect(auto.tick(turn)).toBe(true);
  // A look that never comes ready is waited for no longer than the most.
  let waited = 0;
  while (!auto.tick({ ...turn, ready: false })) waited += turn.dt;
  expect(waited).toBeGreaterThanOrEqual(2 - turn.dt + AUTO_MOST_HELD);
  expect(waited).toBeLessThanOrEqual(2 + AUTO_MOST_HELD);
  // A change by hand forgets the wait.
  for (let i = 0; i < 6; i++) auto.tick({ ...turn, ready: false });
  auto.reset();
  for (let i = 0; i < 3; i++) expect(auto.tick(turn)).toBe(false);
  expect(auto.tick(turn)).toBe(true);
});

test('an auto setup read from storage is put right', () => {
  expect(readAuto(null)).toEqual(AUTO_DEFAULT);
  expect(readAuto({ mode: 'sideways', every: 'soon', unit: 'bars' })).toEqual(AUTO_DEFAULT);
  expect(readAuto({ mode: 'bank', every: 99999, unit: 'beats' })).toEqual({ mode: 'bank', every: 600, unit: 'beats' });
  expect(readAuto({ every: 0.2 }).every).toBe(1);
});

test('every lock covers settings a roll sets, and no lock holds the preset', () => {
  // A roll that puts a look together sets the ROLLED names; one that lands on a whole preset
  // sets every setting a preset may change, and a lock holds against both.
  const set = new Set([...ROLLED, ...SETTINGS.filter((s) => !s.sticky).map((s) => s.name)]);
  for (const names of Object.values(LOCKS)) for (const name of names) expect(set.has(name), name).toBe(true);
  // "keep shape" holds the height and the shape folder's sliders with the shape itself.
  for (const name of ['shape', 'peak', 'lineWidth', 'spread', 'trench']) expect(LOCKS.shape).toContain(name);
  const all = lockedNames(Object.keys(LOCKS));
  expect(all.has('preset')).toBe(false);
  expect(ROLLED_WILD.filter((name) => !all.has(name)).length).toBeGreaterThan(3);
  expect([...lockedNames(['filters', 'nonsense', 'constructor'])]).toEqual(['filter', 'filter2']);
});

test('every target in the list can be read back, and nothing else can', () => {
  const all = targets();
  expect(new Set(all.map((t) => t.target)).size).toBe(all.length);
  for (const { target, label } of all) {
    expect(readTarget(target), target).not.toBe(null);
    expect(label).toEqual(expect.any(String));
  }
  expect(all.filter((t) => t.target.startsWith('do:')).length).toBe(Object.keys(ACTIONS).length);
  for (const bad of ['do:explode', 'slot:0', 'slot:x', 'set:nothing', 'roll', '', null, 'do:constructor', 'set:__proto__']) expect(readTarget(bad), String(bad)).toBe(null);
  expect(readTarget('slot:12')).toEqual({ kind: 'slot', name: 12 });
});

test('a knob reaches both ends of a slider, on its steps, and every choice of a list', () => {
  const peak = setting('peak');
  expect(valueAt(peak, 0)).toBe(peak.min);
  expect(valueAt(peak, 1)).toBe(peak.max);
  expect(valueAt(peak, 0.5)).toBe(0.78);
  expect(valueAt(peak, -3)).toBe(peak.min);
  expect(valueAt(peak, NaN)).toBe(peak.min);
  const shape = setting('shape');
  const reached = new Set();
  for (let i = 0; i <= 127; i++) reached.add(valueAt(shape, i / 127));
  expect([...reached]).toEqual(shape.choices);
  expect(valueAt(setting('rising'), 0.49)).toBe(false);
  expect(valueAt(setting('rising'), 0.5)).toBe(true);
  expect(valueAt(setting('colours'), 1, ['a', 'b'])).toBe('b');
});

test('midi messages are read by kind', () => {
  expect(readMidi([0x90, 36, 100])).toEqual({ kind: 'note', number: 36, value: 100 / 127, channel: 1 });
  expect(readMidi([0x99, 40, 127]).channel).toBe(10);
  // A note let go, either way it is sent, is nothing.
  expect(readMidi([0x90, 36, 0])).toBe(null);
  expect(readMidi([0x80, 36, 64])).toBe(null);
  expect(readMidi([0xb0, 7, 127])).toEqual({ kind: 'cc', number: 7, value: 1, channel: 1 });
  expect(readMidi([0xc2, 5])).toEqual({ kind: 'program', number: 5, value: 1, channel: 3 });
  expect(readMidi([0xf8])).toBe(null);
  expect(readMidi([0xb0, 7])).toBe(null);
  expect(readMidi(null)).toBe(null);
});

test('pads and program changes reach the bank until something else is learned', () => {
  const mapping = createMapping();
  expect(mapping.targetOf(readMidi([0x90, 36, 90]))).toBe('slot:1');
  expect(mapping.targetOf(readMidi([0x90, 51, 90]))).toBe('slot:16');
  expect(mapping.targetOf(readMidi([0x90, 52, 90]))).toBe(null);
  expect(mapping.targetOf(readMidi([0xc0, 2]))).toBe('slot:3');
  expect(mapping.targetOf(readMidi([0xb0, 7, 64]))).toBe(null);

  mapping.bind(readMidi([0x90, 36, 90]), 'do:roll');
  mapping.bind(readMidi([0xb0, 7, 64]), 'set:peak');
  expect(mapping.targetOf(readMidi([0x93, 36, 1]))).toBe('do:roll');
  expect(mapping.boundTo('set:peak')).toEqual(['cc 7']);
  // What was learned comes back from storage, without anything that is not a target.
  const again = createMapping({ ...mapping.entries(), 'cc 9': 'do:explode', nonsense: 'do:roll' });
  expect(again.entries()).toEqual({ 'note 36': 'do:roll', 'cc 7': 'set:peak' });
  expect(again.forget('do:roll')).toBe(1);
  expect(again.targetOf(readMidi([0x90, 36, 90]))).toBe('slot:1');
  expect(keyOf({ kind: 'cc', number: 7 })).toBe('cc 7');
});

// A browser hands each request for the controllers its own copy of them, and each copy
// passes on every message. This one answers when told to, and refuses as often as asked.
function midiHost({ refusals = 0 } = {}) {
  const inputs = [];
  let answer;
  const asked = new Promise((resolve) => { answer = resolve; });
  return {
    inputs,
    answer: () => answer(),
    requests: 0,
    async requestMIDIAccess() {
      this.requests += 1;
      await asked;
      if (refusals-- > 0) throw new Error('not allowed');
      const input = { name: 'pads', onmidimessage: null };
      inputs.push(input);
      return { inputs: new Map([['pads', input]]), onstatechange: null };
    },
  };
}

test('connecting twice at once opens the controllers once, so each message is heard once', async () => {
  const host = midiHost();
  const heard = [];
  const midi = createMidi({ onMessage: (message) => heard.push(message), onDevices() {}, host });
  const first = midi.connect();
  const second = midi.connect();
  host.answer();
  expect(await Promise.all([first, second])).toEqual([true, true]);
  expect(host.requests).toBe(1);
  for (const input of host.inputs) input.onmidimessage?.({ data: [0x90, 36, 100] });
  expect(heard).toEqual([readMidi([0x90, 36, 100])]);
  // Once connected, the controllers are not asked for again.
  expect(await midi.connect()).toBe(true);
  expect(host.requests).toBe(1);
});

test('a refused connect can be asked again', async () => {
  const host = midiHost({ refusals: 1 });
  const midi = createMidi({ onMessage() {}, onDevices() {}, host });
  host.answer();
  expect(await midi.connect()).toBe(false);
  expect(midi.connected).toBe(false);
  expect(await midi.connect()).toBe(true);
  expect(host.requests).toBe(2);
});

test('a button that sends a control change presses once on the way down', () => {
  const pressed = createPresses();
  const cc = (value) => ({ kind: 'cc', number: 20, value });
  expect(pressed(cc(1))).toBe(true);
  expect(pressed(cc(1))).toBe(false);
  expect(pressed(cc(0))).toBe(false);
  expect(pressed(cc(0.2))).toBe(false);
  expect(pressed(cc(0.9))).toBe(true);
  expect(pressed({ kind: 'note', number: 36, value: 0.1 })).toBe(true);
});

test('osc addresses ask for what they say', () => {
  expect(routeOsc('/pulsr/roll')).toEqual({ run: 'do:roll' });
  expect(routeOsc('/pulsr/roll', [1])).toEqual({ run: 'do:roll' });
  // A button coming back up.
  expect(routeOsc('/pulsr/roll', [0])).toBe(null);
  expect(routeOsc('/pulsr/back/')).toEqual({ run: 'do:back' });
  expect(routeOsc('/pulsr/slot', [3])).toEqual({ run: 'slot:3' });
  expect(routeOsc('/pulsr/slot/7', [1])).toEqual({ run: 'slot:7' });
  expect(routeOsc('/pulsr/slot/7', [0])).toBe(null);
  expect(routeOsc('/pulsr/slot/next')).toEqual({ run: 'do:slot next' });
  expect(routeOsc('/pulsr/slot', [0.5])).toBe(null);
  expect(routeOsc('/pulsr/save', [2])).toEqual({ save: 2 });
  expect(routeOsc('/pulsr/preset', ['sumi'])).toEqual({ set: 'preset', value: 'sumi' });
  expect(routeOsc('/pulsr/preset')).toBe(null);
  expect(routeOsc('/pulsr/preset/previous')).toEqual({ run: 'do:preset previous' });
  expect(routeOsc('/pulsr/palette')).toEqual({ run: 'do:palette' });
  expect(routeOsc('/pulsr/palette', ['nord'])).toEqual({ set: 'palette', value: 'nord' });
  expect(routeOsc('/pulsr/blackout')).toEqual({ switch: 'blackout', on: undefined });
  expect(routeOsc('/pulsr/blackout', [1])).toEqual({ switch: 'blackout', on: true });
  expect(routeOsc('/pulsr/freeze', [0])).toEqual({ switch: 'freeze', on: false });
  expect(routeOsc('/pulsr/auto', [true])).toEqual({ switch: 'auto', on: true });
  expect(routeOsc('/pulsr/set/peak', [0.8])).toEqual({ set: 'peak', value: 0.8 });
  expect(routeOsc('/pulsr/knob/peak', [0.25])).toEqual({ run: 'set:peak', amount: 0.25 });
  expect(routeOsc('/pulsr/knob/peak', ['x'])).toBe(null);
  expect(routeOsc('/pulsr/look', ['preset=sumi'])).toEqual({ look: 'preset=sumi' });
  expect(routeOsc('/pulsr/view/reset')).toEqual({ run: 'do:view reset' });
  expect(routeOsc('/pulsr/constructor')).toBe(null);
  for (const other of ['/other/roll', '/pulsr/', '/pulsr/unknown', 'pulsr/roll', null]) expect(routeOsc(other), String(other)).toBe(null);
  // Every address that presses names an action there is.
  for (const path of ['roll', 'back', 'view/reset', 'preset/next', 'preset/previous', 'slot/next', 'slot/previous']) {
    expect(readTarget(routeOsc(`/pulsr/${path}`).run), path).not.toBe(null);
  }
});

// An OSC string: its text, a zero, and zeros up to a multiple of four bytes.
const padded = (string) => {
  const bytes = [...new TextEncoder().encode(string), 0];
  while (bytes.length % 4) bytes.push(0);
  return bytes;
};
const int32 = (n) => [...new Uint8Array(new Int32Array([n]).buffer)].reverse();
const float32 = (n) => [...new Uint8Array(new Float32Array([n]).buffer)].reverse();
const message = (address, tags, ...parts) => [...padded(address), ...padded(`,${tags}`), ...parts.flat()];

test('osc packets are read: messages, their arguments, and bundles', () => {
  expect(readOsc(new Uint8Array(message('/pulsr/roll', '')))).toEqual([{ address: '/pulsr/roll', args: [] }]);
  // No type tags at all, as some senders write a message without arguments.
  expect(readOsc(new Uint8Array(padded('/pulsr/roll')))).toEqual([{ address: '/pulsr/roll', args: [] }]);
  const mixed = readOsc(new Uint8Array(message('/pulsr/x', 'ifsTF', int32(-3), float32(0.5), padded('sumi'))));
  expect(mixed).toEqual([{ address: '/pulsr/x', args: [-3, 0.5, 'sumi', true, false] }]);

  const one = message('/pulsr/slot', 'i', int32(4));
  const two = message('/pulsr/knob/peak', 'f', float32(0.25));
  const bundle = [...padded('#bundle'), 0, 0, 0, 0, 0, 0, 0, 1, ...int32(one.length), ...one, ...int32(two.length), ...two];
  expect(readOsc(new Uint8Array(bundle))).toEqual([{ address: '/pulsr/slot', args: [4] }, { address: '/pulsr/knob/peak', args: [0.25] }]);
  // A Node Buffer that is a slice of a larger one reads the same.
  const pool = new Uint8Array(64 + bundle.length);
  pool.set(bundle, 64);
  expect(readOsc(pool.subarray(64)).length).toBe(2);
});

test('a packet that is cut short or is not osc gives nothing and does not throw', () => {
  const whole = message('/pulsr/set/peak', 'f', float32(0.5));
  for (let cut = 0; cut < whole.length; cut++) expect(() => readOsc(new Uint8Array(whole.slice(0, cut)))).not.toThrow();
  expect(readOsc(new Uint8Array(whole.slice(0, whole.length - 4)))).toEqual([{ address: '/pulsr/set/peak', args: [] }]);
  expect(readOsc(new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]))).toEqual([]);
  expect(readOsc(new Uint8Array(0))).toEqual([]);
  // A bundle whose part claims more bytes than there are.
  expect(readOsc(new Uint8Array([...padded('#bundle'), 0, 0, 0, 0, 0, 0, 0, 1, ...int32(9999), 1, 2, 3, 4]))).toEqual([]);
});

test('messages sent to the port arrive, and a port that is not one is refused', async () => {
  expect(await listenOsc(80, () => {})).toEqual({ ok: false, why: 'not a port' });
  expect((await listenOsc('9000', () => {})).ok).toBe(false);
  const got = [];
  let arrived;
  const first = new Promise((resolve) => { arrived = resolve; });
  const port = 49152 + Math.floor(Math.random() * 10000);
  const heard = await listenOsc(port, (each) => { got.push(each); arrived(); }, '127.0.0.1');
  expect(heard.ok).toBe(true);
  const sender = dgram.createSocket('udp4');
  await new Promise((resolve) => sender.send(new Uint8Array(message('/pulsr/slot', 'i', int32(4))), port, '127.0.0.1', resolve));
  await first;
  sender.close();
  heard.close();
  expect(got).toEqual([{ address: '/pulsr/slot', args: [4] }]);
});

// ---- the control list ------------------------------------------------------------------

test('every osc address in the control list is one the page answers to', () => {
  expect(OSC.length).toBeGreaterThan(15);
  for (const entry of OSC) {
    const [address, ...args] = entry.try;
    expect(routeOsc(address, args), entry.address).not.toBeNull();
    // The message tried is one of the address as it is listed.
    const shape = new RegExp(`^${entry.address.replace(/<[^>]+>/g, '[^/]+')}$`);
    expect(address, entry.address).toMatch(shape);
  }
});

test('the control list names every setting a message can move, with what it takes', () => {
  const rows = settingRows();
  for (const row of rows) {
    expect(readTarget(`set:${row.name}`), row.name).not.toBeNull();
    expect(row.takes, row.name).toMatch(/\S/);
  }
  expect(rows.map((row) => row.name)).toEqual(targets().filter((t) => t.target.startsWith('set:')).map((t) => t.target.slice(4)));
  expect(rows.find((row) => row.name === 'speed').takes).toBe('2 to 80');
  expect(rows.find((row) => row.name === 'rising').takes).toBe('0 or 1');
});

test('the control list says where the pads land as the mapping has them', () => {
  const mapping = createMapping();
  const [first, last] = MIDI[0][0].match(/\d+/g).map(Number);
  expect(mapping.targetOf({ kind: 'note', number: first })).toBe('slot:1');
  expect(mapping.targetOf({ kind: 'note', number: last + 1 })).toBeNull();
  expect(mapping.targetOf({ kind: 'note', number: last })).toBe(`slot:${last - first + 1}`);
  expect(TIES).toEqual(Object.values(ACTIONS));
});

// The README carries the list as well, written out by hand.
test('the README lists every key, osc address and setting of the control list', () => {
  const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf8');
  const fold = readme.slice(readme.indexOf('<details>'), readme.indexOf('</details>'));
  expect(fold.length).toBeGreaterThan(1000);
  for (const [key, does] of KEYS) expect(fold, key).toContain(`| \`${key}\` | ${does} |`);
  for (const entry of OSC) expect(fold, entry.address).toContain(`| \`${entry.takes ? `${entry.address} ${entry.takes}` : entry.address}\` | ${entry.does} |`);
  for (const row of settingRows()) expect(fold, row.name).toContain(`| \`${row.name}\` | ${row.label} | ${row.takes} |`);
});

// The sheet on the page and the list on paper are the one piece of markup.
test('the control list as markup carries every row, and the osc part only where asked', () => {
  const whole = listMarkup({ where: 'send to <here> & there', version: '1.2.3', buttons: ['print', 'close'] });
  for (const [key] of KEYS) expect(whole, key).toContain(`<code>${key}</code>`);
  for (const row of settingRows()) expect(whole, row.name).toContain(`<code>${row.name}</code>`);
  // What an address takes is written with angle brackets, which must come out as text.
  expect(whole).toContain('<code>/pulsr/slot &lt;n&gt;</code>');
  expect(whole).toContain('<p class="where">send to &lt;here&gt; &amp; there</p>');
  expect(whole).not.toMatch(/<(?!\/?(header|h2|h3|span|button|table|tr|th|td|code|p|footer)\b)/);
  expect(whole).toContain('<button class="link" data-does="print">print</button>');
  expect(whole).toContain('<footer>pulsr 1.2.3</footer>');

  const page = listMarkup({ osc: false });
  expect(page).toContain('<h3>midi</h3>');
  expect(page).not.toContain('/pulsr/');
  expect(page).not.toContain('<button');
  expect(page).not.toContain('<footer>');
});

test('changes that wait for a frame keep the newest of each kind, in the order they last came', () => {
  const waiting = createWaiting();
  expect(waiting.size).toBe(0);
  waiting.put('set:rows', 'rows 40');
  waiting.put('look', 'look a');
  waiting.put('set:rows', 'rows 41');
  waiting.put('set:tilt', 'tilt 2');
  waiting.put('set:rows', 'rows 42');
  expect(waiting.size).toBe(3);
  expect(waiting.take()).toEqual(['look a', 'tilt 2', 'rows 42']);
  // Taken, they are gone.
  expect(waiting.size).toBe(0);
  expect(waiting.take()).toEqual([]);
});

test('clear screen answers to its own names and to the old ones', () => {
  expect(ACTIONS.clear).toBe('clear screen');
  expect(ACTIONS).not.toHaveProperty('performance');
  expect(readTarget('do:clear')).toEqual({ kind: 'do', name: 'clear' });
  expect(readTarget('do:performance')).toEqual({ kind: 'do', name: 'clear' });
  expect(routeOsc('/pulsr/clear', [1])).toEqual({ switch: 'clear', on: true });
  expect(routeOsc('/pulsr/performance', [0])).toEqual({ switch: 'clear', on: false });
  expect(routeOsc('/pulsr/performance', [])).toEqual({ switch: 'clear', on: undefined });
  expect(targets().map((t) => t.target)).not.toContain('do:performance');
});

test('a MIDI tie saved to clear screen\'s old name loads under its new one, runs it, and can be untied', () => {
  const mapping = createMapping({ 'note 40': 'do:performance', 'cc 3': 'do:roll' });
  expect(mapping.entries()).toEqual({ 'note 40': 'do:clear', 'cc 3': 'do:roll' });
  expect(mapping.boundTo('do:clear')).toEqual(['note 40']);
  const pad = readMidi([0x90, 40, 90]);
  expect(readTarget(mapping.targetOf(pad))).toEqual({ kind: 'do', name: 'clear' });
  expect(mapping.forget('do:clear')).toBe(1);
  expect(mapping.boundTo('do:clear')).toEqual([]);
  // Untied, the pad goes back to its slot.
  expect(mapping.targetOf(pad)).toBe('slot:5');
  expect(mapping.entries()).toEqual({ 'cc 3': 'do:roll' });
});
