import { readFileSync, readdirSync } from 'node:fs';
import { expect, test, vi } from 'vitest';
import { pictureBox, shareOnPicture, shareOf } from '../src/desk/letterbox.js';
import { createDeskLink } from '../src/desk/link.js';
import { tagText, standingText, FACTS_SILENT_MS } from '../src/desk/preview.js';
import { routeOf, meterShare } from '../src/desk/sound.js';
import { projectorNone, sizeLabel } from '../src/desk/output.js';
import { DESK_KEY, readDeskPrefs, writeDeskPrefs } from '../src/desk/prefs.js';
import { PAD_PAGES, PADS_A_PAGE, padClick, padPage, padsOn } from '../src/desk/pads.js';
import { SEEK_STEP_S, deskKey, deskKeydown } from '../src/desk/keys.js';
import { tempoText } from '../src/desk/show.js';
import { oscWhere } from '../src/desk/control.js';
import { deskColumns } from '../src/desk/settings.js';
import { SETTINGS } from '../src/settings.js';
import { LINK_VERSION } from '../src/link/state.js';
import { OUTPUT_SIZES } from '../desktop/sizes.js';

// A stand-in for a MessagePort: what is posted is kept, and `hear` delivers a message.
function fakePort() {
  const port = {
    posted: [],
    onmessage: null,
    closed: false,
    postMessage(message, transfer) {
      port.posted.push({ message, transfer });
    },
    close() {
      port.closed = true;
    },
    hear(data) {
      port.onmessage?.({ data });
    },
  };
  return port;
}

test('the picture sits in the preview letterboxed, and a point in the bars is nowhere', () => {
  const wide = { width: 1920, height: 1080 };
  expect(pictureBox({ width: 960, height: 600 }, wide)).toEqual({ left: 0, top: 30, width: 960, height: 540 });
  expect(shareOnPicture({ x: 480, y: 300 }, { width: 960, height: 600 }, wide)).toEqual({ x: 0.5, y: 0.5 });
  expect(shareOnPicture({ x: 480, y: 10 }, { width: 960, height: 600 }, wide)).toBeNull();
  const tall = { width: 1080, height: 1920 };
  expect(pictureBox({ width: 960, height: 540 }, tall).width).toBeCloseTo(303.75);
});

test('a drag that has left the picture still has a place, past its edge', () => {
  const wide = { width: 1920, height: 1080 };
  expect(shareOf({ x: 480, y: 0 }, { width: 960, height: 600 }, wide)).toEqual({ x: 0.5, y: -30 / 540 });
  expect(shareOf({ x: 1200, y: 300 }, { width: 960, height: 600 }, wide).x).toBeCloseTo(1.25);
  // An empty box or an unknown output shape has no picture to be on.
  expect(shareOnPicture({ x: 0, y: 0 }, { width: 0, height: 0 }, wide)).toBeNull();
  expect(shareOnPicture({ x: 0, y: 0 }, { width: 960, height: 540 }, null)).toBeNull();
});

test('the desk asks for the whole state when it connects', () => {
  const port = fakePort();
  createDeskLink(port);
  expect(port.posted[0].message).toEqual({ name: 'hello', args: [] });
  expect(port.posted).toHaveLength(1);
});

test('an answer goes to the request that asked for it', async () => {
  const port = fakePort();
  const link = createDeskLink(port);
  const look = link.ask('copyLook');
  const bank = link.ask('exportBank');
  const [, first, second] = port.posted.map((p) => p.message);
  expect(first.name).toBe('copyLook');
  expect(second.name).toBe('exportBank');
  expect(first.id).not.toEqual(second.id);
  // Answered the other way round, each still gets its own.
  port.hear({ v: LINK_VERSION, kind: 'answer', id: second.id, value: '{"slots":[]}' });
  port.hear({ v: LINK_VERSION, kind: 'answer', id: first.id, value: 'preset=moon' });
  await expect(look).resolves.toBe('preset=moon');
  await expect(bank).resolves.toBe('{"slots":[]}');
});

test('the desk keeps the state it is sent and says which parts changed', () => {
  const port = fakePort();
  const link = createDeskLink(port);
  const heard = vi.fn();
  link.onChange(heard);
  port.hear({ v: LINK_VERSION, kind: 'changes', parts: { view: 'live' } });
  expect(link.state).toEqual({ view: 'live' });
  port.hear({ v: LINK_VERSION, kind: 'state', state: { view: 'waiting', sound: { level: 0 } } });
  expect(link.state).toEqual({ view: 'waiting', sound: { level: 0 } });
  port.hear({ v: LINK_VERSION, kind: 'changes', parts: { sound: { level: 0.5 } } });
  expect(heard.mock.calls.map(([, changed]) => [...changed])).toEqual([['view'], ['view', 'sound'], ['sound']]);
  // A message from another build, and an answer nobody asked for, change nothing.
  port.hear({ v: LINK_VERSION + 1, kind: 'state', state: {} });
  port.hear({ v: LINK_VERSION, kind: 'answer', id: 99, value: 'x' });
  expect(heard).toHaveBeenCalledTimes(3);
  expect(link.state.sound.level).toBe(0.5);
});

test('files go across moved rather than copied, and a closed link answers nothing', async () => {
  const port = fakePort();
  const link = createDeskLink(port);
  const bytes = new ArrayBuffer(4);
  link.post('playFiles', [[{ name: 'a.wav', type: 'audio/wav', lastModified: 1, bytes }]], [bytes]);
  expect(port.posted[1].message.name).toBe('playFiles');
  expect(port.posted[1].transfer).toEqual([bytes]);
  link.send('seek', 12);
  expect(port.posted[2].message).toEqual({ name: 'seek', args: [12] });
  const waiting = link.ask('copyLook');
  link.close();
  expect(port.closed).toBe(true);
  await expect(waiting).resolves.toBeNull();
});

test('the corner tag says where the picture goes, at its real size and measured rate', () => {
  const facts = { size: { name: '1920x1080', width: 1920, height: 1080 }, name: 'pulsr', fps: 60, projector: null, failure: null };
  expect(tagText(facts, 'syphon')).toBe('out: syphon "pulsr" 1920×1080 60 fps · projector off');
  expect(tagText({ ...facts, size: { name: '1080x1920', width: 1080, height: 1920 }, fps: 47 }, 'syphon')).toBe('out: syphon "pulsr" 1080×1920 47 fps · projector off');
  expect(tagText(null, 'syphon')).toBe('out: syphon, waiting for the app');
  // The projector's own rate, the frames a second it shows, which can be below the rate sent.
  expect(tagText({ ...facts, projector: { id: 2, label: 'Epson', fps: 48 } }, 'syphon')).toBe('out: syphon "pulsr" 1920×1080 60 fps · projector on "Epson" 48 fps');
});

test('the standing line has words for every failure, and for an app gone quiet', () => {
  for (const kind of ['sender', 'crashed', 'stalled', 'dropping', 'binding']) {
    const text = standingText({ failure: { kind, detail: 'because' } });
    expect(text, kind).toMatch(/\S/);
    expect(text, kind).toContain('because');
  }
  expect(standingText({ failure: { kind: 'something new', detail: '' } })).toMatch(/\S/);
  expect(standingText({ failure: null })).toBe('');
  expect(standingText({ failure: null, silent: true })).toMatch(/2 s/);
  expect(FACTS_SILENT_MS).toBe(2000);
});

test('the sound column knows the source that is on from what the page calls it', () => {
  expect(routeOf('computer audio')).toBe('system');
  expect(routeOf('computer audio (screen)')).toBe('system');
  expect(routeOf('microphone')).toBe('mic');
  expect(routeOf('files')).toBe('files');
  expect(routeOf('test signal')).toBe('test');
  expect(routeOf('none')).toBeNull();
  expect(routeOf(undefined)).toBeNull();
  expect(meterShare(0)).toBe(0);
  expect(meterShare(1)).toBe(1);
  expect(meterShare(2)).toBe(1);
  expect(meterShare(0.1)).toBeGreaterThan(0.1);
  expect(meterShare(Number.NaN)).toBe(0);
});

test('the output column lists the five sizes, the portrait one last', () => {
  expect(OUTPUT_SIZES.map(sizeLabel)).toEqual(['1280×720', '1920×1080', '2560×1440', '3840×2160', '1080×1920 portrait']);
});

test('with no display but the desk\'s, the output column says the picture goes to Syphon only', () => {
  expect(projectorNone([], 'syphon')).toBe('No other display, so the picture is going out to Syphon only.');
  expect(projectorNone([], 'spout')).toMatch(/Spout only/);
  expect(projectorNone([{ id: 2, label: 'Epson' }], 'syphon')).toBe('');
});

test('the desk keeps its own layout under one key, and never the page\'s prefs', () => {
  const kept = new Map();
  const storage = { getItem: (key) => kept.get(key) ?? null, setItem: (key, value) => kept.set(key, value) };
  expect(readDeskPrefs(storage)).toEqual({});
  writeDeskPrefs(storage, { scroll: { 'sound-column': 40 } });
  writeDeskPrefs(storage, { page: 2 });
  expect([...kept.keys()]).toEqual([DESK_KEY]);
  expect(DESK_KEY).toBe('pulsrDesk');
  expect(readDeskPrefs(storage)).toEqual({ scroll: { 'sound-column': 40 }, page: 2 });
  kept.set(DESK_KEY, '{not json');
  expect(readDeskPrefs(storage)).toEqual({});
  const broken = { getItem: () => { throw new Error('denied'); }, setItem: () => { throw new Error('denied'); } };
  expect(readDeskPrefs(broken)).toEqual({});
  expect(() => writeDeskPrefs(broken, { page: 1 })).not.toThrow();
});

test('the desk loads no renderer, no sound and none of the page\'s own wiring', () => {
  const folder = new URL('../src/desk/', import.meta.url);
  for (const name of readdirSync(folder).filter((file) => file.endsWith('.js'))) {
    const source = readFileSync(new URL(name, folder), 'utf8');
    const imports = [...source.matchAll(/from\s+'([^']+)'/g)].map((match) => match[1]);
    // The desk's own './prefs.js' is allowed; the page's '../prefs.js' is not.
    for (const path of imports) expect(path, `${name} imports ${path}`).not.toMatch(/(^|\/)main\.js$|\/scene\/|\/audio\/|^\.\.\/prefs\.js$|^three/);
    expect(source, name).not.toMatch(/localStorage\.setItem\(\s*['"]pulsr['"]/);
  }
});

test('pads are laid out four pages of sixteen, the slot that is on lit', () => {
  expect([1, 16, 17, 64].map(padPage)).toEqual([0, 0, 1, 3]);
  expect(PAD_PAGES).toBe(4);
  expect(PADS_A_PAGE).toBe(16);
  // As the bank gives its slots: indexed by slot - 1, empty ones null, up to the last filled.
  const slots = [...Array(16).fill(null), { name: 'first', look: 'preset=sumi' }];
  expect(padsOn(1, slots, 17)[0]).toEqual({ slot: 17, name: 'first', filled: true, on: true });
  expect(padsOn(1, slots, 17)[1]).toEqual({ slot: 18, name: '', filled: false, on: false });
  expect(padsOn(1, slots, 17)).toHaveLength(16);
  expect(padsOn(3, slots, 17).at(-1)).toEqual({ slot: 64, name: '', filled: false, on: false });
  expect(padsOn(0, slots, 17).every((pad) => !pad.filled && !pad.on)).toBe(true);
  // A slot that is on but empty, or a page out of range, or no bank yet, is never trouble.
  expect(padsOn(0, [], 3)[2]).toEqual({ slot: 3, name: '', filled: false, on: false });
  expect(padsOn(9, undefined, 0)[0].slot).toBe(49);
  expect(padPage(0)).toBe(0);
});

// A stand-in for the desk, keeping what each key asked of it.
function fakeDesk() {
  const sent = [];
  const done = [];
  const desk = { sent, done, send: (...args) => sent.push(args) };
  for (const hook of ['options', 'openFiles', 'input', 'escape', 'seekBy', 'single']) desk[hook] = (...args) => done.push([hook, ...args]);
  return desk;
}

test('each key does in the desk what it does in the single window, and clear screen nothing', () => {
  const sends = {
    roll: ['run', 'do:roll'],
    back: ['run', 'do:back'],
    palette: ['run', 'do:palette'],
    colours: ['run', 'do:colours'],
    auto: ['run', 'do:auto'],
    blackout: ['run', 'do:blackout'],
    freeze: ['run', 'do:freeze'],
    'view reset': ['run', 'do:view reset'],
    'slot previous': ['run', 'do:slot previous'],
    'slot next': ['run', 'do:slot next'],
    'slot:3': ['run', 'slot:3'],
    'slot:10': ['run', 'slot:10'],
    'keep:3': ['save', 3],
    'step:-1': ['run', 'do:preset previous'],
    'step:1': ['run', 'do:preset next'],
    tap: ['tap'],
    'tap off': ['tapOff'],
    pause: ['pause'],
    'start or stop': ['startOrStop'],
    'next file': ['nextFile'],
    'previous file': ['previousFile'],
    diagnostics: ['diagnostics'],
  };
  for (const [action, message] of Object.entries(sends)) {
    const desk = fakeDesk();
    expect(deskKey(action, desk), action).toBe(true);
    expect(desk.sent, action).toEqual([message]);
    expect(desk.done, action).toEqual([]);
  }
  for (const action of ['clear', 'full screen', 'portrait', 'take', 'sheet view', 'nonsense', null]) {
    const desk = fakeDesk();
    expect(deskKey(action, desk), String(action)).toBe(false);
    expect(desk.sent, String(action)).toEqual([]);
    expect(desk.done, String(action)).toEqual([]);
  }
  for (const [action, hook] of [['options', 'options'], ['open files', 'openFiles'], ['input', 'input'], ['output mode', 'single']]) {
    const desk = fakeDesk();
    expect(deskKey(action, desk)).toBe(true);
    expect(desk.done).toEqual([[hook]]);
    expect(desk.sent).toEqual([]);
  }
});

// A stand-in for the element a key was typed in, matching `selectors` as Element.closest does.
const typedIn = (...selectors) => ({ closest: (wanted) => (selectors.some((s) => wanted.split(',').map((w) => w.trim()).includes(s)) ? {} : null) });

test('a key typed while renaming a pad is the pad\'s', () => {
  const desk = fakeDesk();
  expect(deskKeydown({ key: 'r', code: 'KeyR', target: typedIn('[contenteditable]') }, desk)).toBe(false);
  expect(deskKeydown({ key: '3', code: 'Digit3', target: typedIn('[contenteditable]') }, desk)).toBe(false);
  expect(deskKeydown({ key: 'r', code: 'KeyR', target: typedIn('input:not([type="checkbox"])') }, desk)).toBe(false);
  expect(desk.sent).toEqual([]);
});

test('the desk\'s keys: lists keep their arrows, and a key from elsewhere goes through the same way', () => {
  const desk = fakeDesk();
  // A press with no element, as the projector passes one on.
  expect(deskKeydown({ key: 'r', code: 'KeyR' }, desk)).toBe(true);
  expect(deskKeydown({ key: 'R', code: 'KeyR', shiftKey: true }, desk)).toBe(true);
  expect(deskKeydown({ key: '!', code: 'Digit1', shiftKey: true }, desk)).toBe(true);
  expect(desk.sent).toEqual([['run', 'do:roll'], ['run', 'do:back'], ['save', 1]]);
  desk.sent.length = 0;
  // Shift+O goes back to the single window, and O alone opens files.
  expect(deskKeydown({ key: 'O', code: 'KeyO', shiftKey: true }, desk)).toBe(true);
  expect(deskKeydown({ key: 'o', code: 'KeyO' }, desk)).toBe(true);
  expect(desk.done).toEqual([['single'], ['openFiles']]);
  desk.done.length = 0;
  // On a list the arrows move the list; other keys are the desk's.
  expect(deskKeydown({ key: 'ArrowDown', code: 'ArrowDown', target: typedIn('select') }, desk)).toBe(false);
  expect(deskKeydown({ key: 'ArrowLeft', code: 'ArrowLeft', target: typedIn('select') }, desk)).toBe(false);
  expect(deskKeydown({ key: 'ArrowDown', code: 'ArrowDown', target: typedIn('button') }, desk)).toBe(true);
  // A menu and a slider's knob keep their arrows too, as in the single window.
  for (const key of ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']) {
    expect(deskKeydown({ key, code: key, target: typedIn('menu') }, desk), `${key} on a menu`).toBe(false);
    expect(deskKeydown({ key, code: key, target: typedIn('.tp-sldv_t') }, desk), `${key} on a slider`).toBe(false);
    expect(deskKeydown({ key, code: key, shiftKey: true, target: typedIn('.tp-sldv_t') }, desk), `shift+${key} on a slider`).toBe(false);
  }
  expect(deskKeydown({ key: 'x', code: 'KeyX', target: typedIn('select') }, desk)).toBe(true);
  expect(desk.sent).toEqual([['run', 'do:preset next'], ['run', 'do:blackout']]);
  desk.sent.length = 0;
  // Held keys act once, shortcuts with a modifier are the app's, and clear screen and full screen are nothing.
  expect(deskKeydown({ key: 'r', code: 'KeyR', repeat: true }, desk)).toBe(false);
  expect(deskKeydown({ key: 'r', code: 'KeyR', metaKey: true }, desk)).toBe(false);
  expect(deskKeydown({ key: 'F', code: 'KeyF', shiftKey: true }, desk)).toBe(false);
  expect(deskKeydown({ key: 'f', code: 'KeyF' }, desk)).toBe(false);
  expect(deskKeydown({ key: 'c', code: 'KeyC' }, desk)).toBe(false);
  expect(desk.sent).toEqual([]);
  // Esc closes what the desk has open; shift and the arrows move through a file.
  expect(deskKeydown({ key: 'Escape', code: 'Escape' }, desk)).toBe(true);
  expect(deskKeydown({ key: 'ArrowRight', code: 'ArrowRight', shiftKey: true }, desk)).toBe(true);
  expect(deskKeydown({ key: 'ArrowLeft', code: 'ArrowLeft', shiftKey: true }, desk)).toBe(true);
  expect(desk.done).toEqual([['escape'], ['seekBy', SEEK_STEP_S], ['seekBy', -SEEK_STEP_S]]);
  expect(SEEK_STEP_S).toBe(10);
  expect(deskKeydown({ key: 'p', code: 'KeyP' }, desk)).toBe(true);
  expect(desk.done.at(-1)).toEqual(['options']);
});

test('the tempo beside tap, and where to send OSC from', () => {
  expect(tempoText(0)).toBe('beat from the music');
  expect(tempoText(undefined)).toBe('beat from the music');
  expect(tempoText(119.6)).toBe('120 beats a minute, tapped');
  expect(oscWhere(null, [])).toBe('OSC is off.');
  expect(oscWhere({ on: false, port: 9000 }, [])).toBe('OSC is off.');
  expect(oscWhere({ on: true, port: 9000, why: 'the port is in use' }, [])).toBe('OSC could not listen on port 9000: the port is in use.');
  expect(oscWhere({ on: true, port: 9000, why: '' }, [])).toBe('Listening on port 9000. Send to 127.0.0.1 from this computer.');
  expect(oscWhere({ on: true, port: 9000 }, ['192.168.1.20', '10.0.0.4'])).toBe('Listening on port 9000. Send to 192.168.1.20 or 10.0.0.4 from another device, or to 127.0.0.1 from this computer.');
});

test('a double click names a pad and puts its slot on once', () => {
  expect(padClick({ detail: 1 })).toBe('load');
  expect(padClick({ detail: 1, shiftKey: true })).toBe('keep');
  // The second click of a double click goes on to the naming, and sends nothing.
  expect(padClick({ detail: 2 })).toBeNull();
  expect(padClick({ detail: 2, shiftKey: true })).toBeNull();
  expect(padClick({ detail: 3 })).toBeNull();
  // A click inside a name being typed only places the caret; a press from the keyboard has no count.
  expect(padClick({ detail: 1, inName: true })).toBeNull();
  expect(padClick({ detail: 0 })).toBe('load');
  expect(padClick()).toBe('load');
});

test('the desk shows every setting once, except the cover\'s and the made-up signal\'s', () => {
  const shown = Object.values(deskColumns()).flat();
  const expected = SETTINGS.filter((s) => s.folder !== 'cover' && !s.name.startsWith('demo')).map((s) => s.name);
  expect([...shown].sort()).toEqual([...expected].sort());
  expect(new Set(shown).size).toBe(shown.length);
});
