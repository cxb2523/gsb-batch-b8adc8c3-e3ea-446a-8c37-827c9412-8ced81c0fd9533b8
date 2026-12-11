import { describe, expect, test } from 'vitest';
import { LINK_VERSION, createPublisher, applyMessage } from '../src/link/state.js';
import { ACTIONS_IN, readAction } from '../src/link/actions.js';
import { toTransfer, fromTransfer } from '../src/link/files.js';

describe('state', () => {
  test('changes are sent at most once a frame, and only when there are some', () => {
    const sent = [];
    const pub = createPublisher((m) => sent.push(m));
    pub.put('values', { gain: 1 }); pub.put('values', { gain: 2 }); pub.put('view', 'live');
    pub.flush(); pub.flush();
    expect(sent).toEqual([{ v: LINK_VERSION, kind: 'changes', parts: { values: { gain: 2 }, view: 'live' } }]);
  });
  test('a desk that connects late gets the whole state, not the changes since', () => {
    const sent = [];
    const pub = createPublisher((m) => sent.push(m));
    pub.put('view', 'waiting'); pub.flush(); pub.put('sound', { route: 'system' }); pub.flush();
    pub.whole();
    expect(sent.at(-1)).toEqual({ v: LINK_VERSION, kind: 'state', state: { view: 'waiting', sound: { route: 'system' } } });
  });
  test('a value changed after it was put is sent as it was when put', () => {
    const sent = []; const values = { gain: 1 };
    const pub = createPublisher((m) => sent.push(m));
    pub.put('values', values); values.gain = 5; pub.flush();
    expect(sent[0].parts.values.gain).toBe(1);
  });
  test('a held publisher sends no changes until it has sent the whole state, which carries them', () => {
    const sent = [];
    const pub = createPublisher((m) => sent.push(m));
    pub.put('view', 'waiting'); pub.flush();
    sent.length = 0;
    // A new desk: nothing goes to it before its hello is answered.
    pub.hold();
    pub.put('view', 'live'); pub.put('sound', { level: 1 });
    pub.flush(); pub.flush();
    expect(sent).toEqual([]);
    pub.whole();
    expect(sent).toEqual([{ v: LINK_VERSION, kind: 'state', state: { view: 'live', sound: { level: 1 } } }]);
    // What the whole state carried is not sent again as changes; what comes after is.
    pub.flush();
    expect(sent.length).toBe(1);
    pub.put('view', 'stopped'); pub.flush();
    expect(sent.at(-1)).toEqual({ v: LINK_VERSION, kind: 'changes', parts: { view: 'stopped' } });
  });
  test('the desk applies whole states and changes, and ignores other versions', () => {
    const s1 = applyMessage({}, { v: LINK_VERSION, kind: 'state', state: { view: 'waiting', values: { gain: 1 } } });
    const s2 = applyMessage(s1, { v: LINK_VERSION, kind: 'changes', parts: { view: 'live' } });
    expect(s2).toEqual({ view: 'live', values: { gain: 1 } });
    expect(applyMessage(s2, { v: 99, kind: 'state', state: {} })).toBe(s2);
    expect(applyMessage(s2, { v: LINK_VERSION, kind: 'nonsense' })).toBe(s2);
  });
  test('answers are not state, and junk leaves state alone', () => {
    const s = { view: 'live' };
    expect(applyMessage(s, { v: LINK_VERSION, kind: 'answer', id: 1, value: 'x' })).toBe(s);
    for (const junk of [null, 1, 'x', undefined, {}]) expect(applyMessage(s, junk)).toBe(s);
    expect(applyMessage(s, { v: LINK_VERSION, kind: 'state', state: 3 })).toBe(s);
    expect(applyMessage(s, { v: LINK_VERSION, kind: 'changes', parts: null })).toBe(s);
  });
});

describe('actions', () => {
  test('actions are read by name and argument, and anything else is nothing', () => {
    expect(readAction({ name: 'set', args: ['gain', 2] })).toEqual({ name: 'set', args: ['gain', 2], id: undefined });
    expect(readAction({ name: 'run', args: ['do:roll'] })).not.toBeNull();
    expect(readAction({ name: 'save', args: [0] })).toBeNull();
    expect(readAction({ name: 'save', args: [65] })).toBeNull();
    expect(readAction({ name: 'rm -rf', args: [] })).toBeNull();
    for (const junk of [null, 1, 'set', { name: 'set' }, { name: 'set', args: 'gain' }]) expect(readAction(junk)).toBeNull();
  });
  test('argument types are checked', () => {
    expect(readAction({ name: 'save', args: [1.5] })).toBeNull();
    expect(readAction({ name: 'save', args: [64] })).not.toBeNull();
    expect(readAction({ name: 'lock', args: ['gain', 'yes'] })).toBeNull();
    expect(readAction({ name: 'lock', args: ['gain', true] })).not.toBeNull();
    expect(readAction({ name: 'seek', args: [NaN] })).toBeNull();
    expect(readAction({ name: 'seek', args: [12.5] })).not.toBeNull();
    expect(readAction({ name: 'tap', args: [] })).not.toBeNull();
    expect(readAction({ name: 'copyLook', args: [], id: 3 })).toEqual({ name: 'copyLook', args: [], id: 3 });
    expect(readAction({ name: 'copyLook', args: [], id: {} })).toBeNull();
  });
  test('inherited names are not actions, and hostile input does not throw', () => {
    for (const name of ['constructor', '__proto__', 'toString', 'hasOwnProperty']) {
      expect(readAction({ name, args: [] })).toBeNull();
    }
    const hostile = { get name() { throw new Error('boom'); } };
    expect(readAction(hostile)).toBeNull();
    expect(Object.keys(ACTIONS_IN)).toContain('playFiles');
  });
  test('playFiles takes files as bytes only', () => {
    const one = { name: 'a.mp3', type: 'audio/mpeg', lastModified: 7, bytes: new ArrayBuffer(3) };
    expect(readAction({ name: 'playFiles', args: [[one]] })).not.toBeNull();
    expect(readAction({ name: 'playFiles', args: [[{ ...one, bytes: new Uint8Array(3) }]] })).toBeNull();
    expect(readAction({ name: 'playFiles', args: [[{ ...one, name: 4 }]] })).toBeNull();
    expect(readAction({ name: 'playFiles', args: ['a.mp3'] })).toBeNull();
  });
});

describe('files', () => {
  test('files cross the link as bytes and come back as the same files', async () => {
    const file = new File([new Uint8Array([1, 2, 3])], 'a.mp3', { type: 'audio/mpeg', lastModified: 7 });
    const { list, transfer } = await toTransfer([file]);
    expect(transfer).toEqual([list[0].bytes]);
    const [back] = fromTransfer(list);
    expect([back.name, back.type, back.lastModified, back.size]).toEqual(['a.mp3', 'audio/mpeg', 7, 3]);
  });
});
