import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { autoCountsIn, frozenDraw, letsGoOfHeld, onStageIn, whatDraws } from '../src/output/views.js';
import { createRemoteControls } from '../src/output/controls.js';
import { createActions } from '../src/output/actions.js';
import { ACTIONS_IN } from '../src/link/actions.js';
import { LINK_VERSION } from '../src/link/state.js';

// While frozen the output page must send the same frame, pixel for pixel, every frame: its
// look is drawn once into a held copy, which is all that is shown from then on. Drawing the
// look again would move feedback filters and the camera on. The single window draws nothing
// while frozen, unless a resize has wiped the canvas.
test('while frozen the output page shows its held copy and never draws the look again', () => {
  expect(frozenDraw({ output: true, held: false, resized: false })).toBe('capture');
  expect(frozenDraw({ output: true, held: true, resized: true })).toBe('capture');
  for (let frame = 0; frame < 600; frame++) expect(frozenDraw({ output: true, held: true, resized: false })).toBe('show');
  expect(frozenDraw({ output: false, held: false, resized: false })).toBe('nothing');
  expect(frozenDraw({ output: false, held: false, resized: true })).toBe('redraw');
});

// Chromium stops compositing a canvas that is fully transparent, so a page that blacked its
// picture out with opacity would stop painting, and nothing would go out. On the output page
// blackout is a filter instead; the single window keeps its own rule.
test('the output page blacks out with a filter, so it keeps painting', () => {
  const styles = readFileSync(new URL('../src/styles.css', import.meta.url), 'utf8');
  const main = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
  expect(main).toMatch(/if \(OUTPUT\) document\.documentElement\.dataset\.page = 'output';/);
  expect(styles).toMatch(/\[data-page="output"\] body\.blackout canvas \{ opacity: 1; filter: brightness\(0\); \}/);
  expect(styles).toMatch(/\nbody\.blackout canvas \{ opacity: 0; \}/);
});

// The output page has no cover and no introduction, and it never draws the made-up signal,
// so that nobody takes it for real sound: until a sound is chosen, and after it stops, the
// ridge is flat. The single window draws as it always has.
test('the output page never draws the made-up signal', () => {
  for (const view of ['waiting', 'live', 'stopped']) expect(whatDraws({ output: true, playing: false, view })).toBe('quiet');
  expect(whatDraws({ output: true, playing: true, view: 'live' })).toBe('heard');
  // the single window as today
  expect(whatDraws({ output: false, playing: false, view: 'cover' })).toBe('made');
  expect(whatDraws({ output: false, playing: false, view: 'intro' })).toBe('made');
  expect(whatDraws({ output: false, playing: false, view: 'stopped' })).toBe('quiet');
  expect(whatDraws({ output: false, playing: true, view: 'live' })).toBe('heard');
});

test('on the output page the picture is on stage in every view', () => {
  for (const view of ['waiting', 'live', 'stopped']) expect(onStageIn({ output: true, view })).toBe(true);
  expect(onStageIn({ output: false, view: 'cover' })).toBe(false);
  expect(onStageIn({ output: false, view: 'intro' })).toBe(false);
  expect(onStageIn({ output: false, view: 'live' })).toBe(true);
  expect(onStageIn({ output: false, view: 'stopped' })).toBe(true);
});

// Auto mode counts on the output page whatever its view, as silence counts nothing anyway;
// the single window counts only while sound plays.
test('auto mode counts in every view of the output page', () => {
  for (const view of ['waiting', 'live', 'stopped']) expect(autoCountsIn({ output: true, view })).toBe(true);
  expect(autoCountsIn({ output: false, view: 'live' })).toBe(true);
  for (const view of ['cover', 'intro', 'stopped']) expect(autoCountsIn({ output: false, view })).toBe(false);
});

// A publisher that keeps what was put, as the link's own does.
function fakePublisher() {
  const state = {};
  const puts = [];
  return {
    state,
    puts,
    put(part, value) {
      const copy = structuredClone(value);
      state[part] = copy;
      puts.push(part);
    },
  };
}

const where = { browser: 'chromium', system: 'macos', desktop: true };

function panelArgs(calls = []) {
  const note = (name) => (...args) => { calls.push([name, ...args]); return `${name} done`; };
  return {
    values: { gain: 1, palette: 'mono' },
    onChange: note('change'), onPutBack: note('putBack'), onResetView: note('resetView'), onCopyLook: note('copyLook'),
    onWild: note('wild'), lookText: () => 'look', onPasteLook: note('pasteLook'),
    bank: { onLoad: note('load'), onSave: note('save'), onNew: note('new'), onRemove: note('remove'), onRename: note('rename'), onExport: note('export'), onImport: note('import') },
    rolling: { locked: ['scene'], onLock: note('lock'), flat: false, onFlat: note('flat'), auto: { mode: 'off', every: 20, unit: 'seconds' }, onAuto: note('auto') },
    control: {
      heard: { midi: 'not connected', osc: 'off' }, desktop: true, osc: { on: false, port: 9000, why: '' },
      onClear: note('clear'), onBlackout: note('blackout'), onFreeze: note('freeze'),
      onConnect: async () => 'midi: nothing plugged in', onLearn: async () => 'move a control…', onForget: () => 'learn', onOsc: note('osc'), onList: note('list'),
    },
  };
}

test('the remote controls have the same keys as the real ones', () => {
  const controls = createRemoteControls({ publisher: fakePublisher(), where, on: {} });
  expect(Object.keys(controls).sort()).toEqual(['diagnostics', 'inputs', 'intro', 'list', 'makePanel', 'page', 'picker', 'status', 'transport'].sort());
});

test('the remote controls publish what the real ones would show', () => {
  const publisher = fakePublisher();
  const { status, page, picker, intro, diagnostics, transport, inputs, makePanel } = createRemoteControls({ publisher, where, on: {} });
  status.show('Not listening', 'listen');
  page.setView('stopped');
  expect(publisher.state.sound.status).toEqual({ text: 'Not listening', label: 'listen' });
  expect(publisher.state.view).toBe('stopped');
  expect(page.view()).toBe('stopped');

  // The hint reads back, as the status line's does, and a passing line is cleared by a new status.
  status.hint('Look copied');
  expect(status.hint()).toBe('Look copied');
  expect(publisher.state.sound.hint).toBe('Look copied');
  status.show('Playing a.mp3', 'pause');
  expect(status.hint()).toBe('');
  status.stand('Frozen. Press Z to carry on.');
  expect(publisher.state.sound.standing).toBe('Frozen. Press Z to carry on.');

  const key = status.addKey('n', 'next', () => {});
  expect(() => { key.show(false); key.press(true); key.tip('the next file'); }).not.toThrow();
  expect(publisher.state.control.keys.n).toMatchObject({ label: 'next', shown: false, pressed: true });

  page.flag('files', true);
  expect(page.has('files')).toBe(true);
  expect(publisher.state.sound.files).toBe(true);
  transport.update({ time: 3, duration: 200 });
  expect(publisher.state.sound.progress).toEqual({ time: 3, duration: 200 });
  inputs.open([{ id: 'a', label: 'BlackHole 2ch', loopback: true, extra: 1 }], 'a');
  expect(publisher.state.sound.inputs).toEqual({ list: [{ id: 'a', label: 'BlackHole 2ch', loopback: true }], current: 'a' });
  expect(inputs.isOpen).toBe(false);
  inputs.close();
  expect(publisher.state.sound.inputs).toBeNull();

  // The output page opens nothing of its own: the desk picks files and sends them.
  expect(() => picker.open()).not.toThrow();
  // A failed start is still explained in words.
  expect(intro.explain('files', { why: 'nofiles' })).toBe('None of those were music files.');
  diagnostics.log('hello');
  expect(diagnostics.report()).toContain('hello');
  diagnostics.toggle(true);
  expect(publisher.state.control.diagnostics.open).toBe(true);
  diagnostics.toggle();
  expect(publisher.state.control.diagnostics.open).toBe(false);

  const calls = [];
  const panel = makePanel(panelArgs(calls));
  expect(publisher.state.rolling).toEqual({ locked: ['scene'], flat: false, wild: false, auto: { mode: 'off', every: 20, unit: 'seconds' } });
  // Everything the options show is published as soon as they are made.
  expect(publisher.state.values).toEqual({ gain: 1, palette: 'mono' });
  expect(publisher.state.switches).toEqual({ blackout: false, freeze: false });
  const slots = [{ slot: 3, name: 'first', look: 'preset=sea' }];
  panel.showBank(slots, 3);
  expect(publisher.state.bank).toEqual({ slots, on: 3 });
  panel.showSwitches({ blackout: true, freeze: false });
  expect(publisher.state.switches).toEqual({ blackout: true, freeze: false });
  panel.showAuto({ mode: 'random', every: 10, unit: 'beats' });
  expect(publisher.state.rolling.auto).toEqual({ mode: 'random', every: 10, unit: 'beats' });
  // The tapped tempo, in beats a minute, for the desk to show beside tap: 0 while the beat is the music's.
  expect(publisher.state.control.tempo).toBe(0);
  panel.showTempo(120);
  expect(publisher.state.control.tempo).toBe(120);
  panel.showMidi('midi: nothing plugged in');
  panel.showLearn('learn');
  expect(publisher.state.control).toMatchObject({ midi: 'midi: nothing plugged in', learn: 'learn' });
  panel.refresh();
  expect(publisher.state.values).toEqual({ gain: 1, palette: 'mono' });
  for (const name of ['show', 'hide', 'toggle', 'step']) expect(() => panel[name](1)).not.toThrow();

  // What the desk changes through the panel's callbacks is published as well.
  panel.kept.lock('shape', true);
  expect(publisher.state.rolling.locked).toEqual(['scene', 'shape']);
  panel.kept.flat(true);
  panel.kept.wild(true);
  expect(publisher.state.rolling).toMatchObject({ flat: true, wild: true });
  expect(calls).toContainEqual(['lock', 'shape', true]);
  expect(calls).toContainEqual(['flat', true]);
  expect(calls).toContainEqual(['wild', true]);
});

test('a part that has not changed is not published again', () => {
  const publisher = fakePublisher();
  const { transport } = createRemoteControls({ publisher, where, on: {} });
  transport.update(null);
  const count = publisher.puts.length;
  transport.update(null);
  expect(publisher.puts.length).toBe(count);
});

// Spies for every function the desk's actions reach.
function spies() {
  const calls = [];
  const names = Object.keys(ACTIONS_IN);
  const deps = Object.fromEntries(names.map((name) => [name, (...args) => { calls.push([name, ...args]); return `${name} answer`; }]));
  return { calls, deps };
}

test('desk actions reach the page\'s functions, and clear screen does nothing in output mode', () => {
  const { calls, deps } = spies();
  const { run } = createActions({ ...deps, output: true, post: () => {} });
  run({ name: 'set', args: ['gain', 2] });
  expect(calls).toEqual([['set', 'gain', 2]]);
  calls.length = 0;

  run({ name: 'run', args: ['do:clear'] });
  run({ name: 'run', args: ['do:performance'] });
  run({ name: 'switch', args: ['clear', true] });
  expect(calls).toEqual([]);

  run({ name: 'run', args: ['do:roll'] });
  run({ name: 'switch', args: ['blackout', true] });
  expect(calls).toEqual([['run', 'do:roll'], ['switch', 'blackout', true]]);
  calls.length = 0;

  const list = [{ name: 'a.mp3', type: 'audio/mpeg', lastModified: 1, bytes: new Uint8Array([1, 2, 3]).buffer }];
  run({ name: 'playFiles', args: [list] });
  expect(calls[0][0]).toBe('playFiles');
  expect(calls[0][1][0]).toBeInstanceOf(File);
  expect(calls[0][1][0].name).toBe('a.mp3');
  calls.length = 0;

  expect(() => run({ name: 'nonsense', args: [] })).not.toThrow();
  expect(() => run({ name: 'set', args: [3] })).not.toThrow();
  expect(() => run(null)).not.toThrow();
  expect(calls).toEqual([]);

  // In the single window's own terms clear screen is an action like any other.
  const single = spies();
  createActions({ ...single.deps, output: false, post: () => {} }).run({ name: 'run', args: ['do:clear'] });
  expect(single.calls).toEqual([['run', 'do:clear']]);
});

test('answered actions reply on the link with their id, and only with one', async () => {
  const { deps } = spies();
  const posted = [];
  const { run } = createActions({ ...deps, exportBank: async () => '{"slots":[]}', output: true, post: (message) => posted.push(message) });
  await run({ name: 'copyLook', args: [], id: 7 });
  await run({ name: 'exportBank', args: [], id: 'b' });
  await run({ name: 'midiConnect', args: [] });
  await run({ name: 'save', args: [3], id: 9 });
  expect(posted).toEqual([
    { v: LINK_VERSION, kind: 'answer', id: 7, value: 'copyLook answer' },
    { v: LINK_VERSION, kind: 'answer', id: 'b', value: '{"slots":[]}' },
  ]);
});

test('an action that throws does not reach the link\'s handler', async () => {
  const posted = [];
  const { run } = createActions({ output: true, post: (m) => posted.push(m), set: () => { throw new Error('no'); }, copyLook: () => { throw new Error('no'); } });
  expect(() => run({ name: 'set', args: ['gain', 2] })).not.toThrow();
  await run({ name: 'copyLook', args: [], id: 1 });
  expect(posted).toEqual([{ v: LINK_VERSION, kind: 'answer', id: 1, value: null }]);
});

// Everything the output page paints goes out to other software, so nothing but the picture
// may ever show there: not the status line, a hint, a standing line or the cover's nudge.
test('the output page shows nothing but its canvas', () => {
  const styles = readFileSync(new URL('../src/styles.css', import.meta.url), 'utf8');
  expect(styles).toMatch(/\[data-page="output"\] body > :not\(canvas\) \{ display: none !important; \}/);
  expect(styles).toMatch(/\[data-page="output"\] body::before, \[data-page="output"\] body::after \{ content: none !important; \}/);
  // and the canvas itself is never hidden there
  expect(styles).not.toMatch(/\[data-page="output"\][^{]*canvas \{[^}]*(display: none|visibility: hidden|opacity: 0;)/);
});

// The output page takes no raw keys, has no take keys even in a build with takes, and
// clear screen does nothing there.
test('the output page leaves out the keys, the takes and clear screen', () => {
  const main = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
  expect(main).toMatch(/const TAKES = __PULSR_TAKES__ && !OUTPUT;/);
  expect(main).toMatch(/if \(!OUTPUT\) listenForKeys\(\);/);
  expect(main).toMatch(/function switchClear\(on = !clearing\) \{\n  if \(OUTPUT\) return;/);
  expect(main.match(/addEventListener\('keydown'/g).length).toBe(main.slice(main.indexOf('function listenForKeys')).match(/addEventListener\('keydown'/g).length + 1);
});

test('an OSC change from the desk is put on only as far as it makes sense', async () => {
  const calls = [];
  const args = panelArgs(calls);
  args.control.onOsc = async (change) => { calls.push(['osc', change]); };
  const { makePanel } = createRemoteControls({ publisher: fakePublisher(), where, on: {} });
  const panel = makePanel(args);
  await panel.kept.osc({ on: true, port: 9001, why: 'sneaky' });
  await panel.kept.osc({ on: 'yes', port: 80 });
  expect(calls).toEqual([['osc', { on: true, port: 9001 }], ['osc', {}]]);
});

// A blackout or a freeze on the output page is the performer's to lift: a stop, or a file that
// ends, leaves it on. In the single window it belongs to the music it was held over.
test('on the output page a change of view never lifts blackout or freeze', () => {
  for (const was of ['waiting', 'live', 'stopped']) {
    for (const view of ['waiting', 'live', 'stopped']) expect(letsGoOfHeld({ output: true, was, view })).toBe(false);
  }
  // the single window as today
  expect(letsGoOfHeld({ output: false, was: 'live', view: 'stopped' })).toBe(true);
  expect(letsGoOfHeld({ output: false, was: 'live', view: 'cover' })).toBe(true);
  expect(letsGoOfHeld({ output: false, was: 'stopped', view: 'intro' })).toBe(true);
  expect(letsGoOfHeld({ output: false, was: 'stopped', view: 'live' })).toBe(false);
  expect(letsGoOfHeld({ output: false, was: 'live', view: 'live' })).toBe(false);
  expect(letsGoOfHeld({ output: false, was: 'stopped', view: 'stopped' })).toBe(false);
});
