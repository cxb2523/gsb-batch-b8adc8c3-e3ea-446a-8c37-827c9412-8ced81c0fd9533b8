import { expect, test } from 'vitest';
import { MOST_SLOTS, createBank, readBank, writeBank } from '../src/bank.js';
import { createPrefs } from '../src/prefs.js';

const A = 'preset=immersive&line=neon';
const B = 'preset=closeup&peak=0.80';

test('a slot keeps its number when the ones before it are emptied', () => {
  const bank = createBank();
  expect(bank.add(A, 'first')).toBe(1);
  expect(bank.add(B)).toBe(2);
  expect(bank.put(5, A, 'fifth')).toBe(true);
  expect(bank.remove(1)).toBe(true);
  expect(bank.filled()).toEqual([2, 5]);
  expect(bank.slots()).toEqual([null, { name: 'look 2', look: B }, null, null, { name: 'fifth', look: A }]);
  // The lowest empty slot is the next to be filled.
  expect(bank.add(A)).toBe(1);
});

test('keeping a look over a slot keeps the slot’s name', () => {
  const bank = createBank();
  bank.put(3, A, 'sunset');
  bank.put(3, B);
  expect(bank.get(3)).toEqual({ name: 'sunset', look: B });
  bank.rename(3, '   ');
  expect(bank.get(3).name).toBe('look 3');
});

test('only looks are kept, and only in slots there are', () => {
  const bank = createBank();
  expect(bank.put(1, 'hello there')).toBe(false);
  expect(bank.put(1, '')).toBe(false);
  expect(bank.put(0, A)).toBe(false);
  expect(bank.put(MOST_SLOTS + 1, A)).toBe(false);
  expect(bank.put(1.5, A)).toBe(false);
  expect(bank.get(99)).toBe(null);
  expect(bank.slots()).toEqual([]);
});

test('stepping goes through the filled slots and comes round', () => {
  const bank = createBank();
  expect(bank.step(0, 1)).toBe(0);
  for (const n of [2, 5, 9]) bank.put(n, A);
  expect(bank.step(0, 1)).toBe(2);
  expect(bank.step(2, 1)).toBe(5);
  expect(bank.step(9, 1)).toBe(2);
  expect(bank.step(2, -1)).toBe(9);
  // From a slot that has since been emptied, the nearest one in the direction asked for.
  expect(bank.step(6, 1)).toBe(9);
  expect(bank.step(6, -1)).toBe(5);
  expect(bank.step(0, -1)).toBe(9);
});

test('a bank survives being written to a file and read back', () => {
  const bank = createBank();
  bank.put(1, A, 'one');
  bank.put(4, B, 'four');
  const again = createBank(readBank(writeBank(bank.slots())));
  expect(again.slots()).toEqual(bank.slots());
});

test('a file that is not a bank is not read as one', () => {
  expect(readBank('not json')).toBe(null);
  expect(readBank('{"slots":[]}')).toBe(null);
  expect(readBank('{"pulsr":"bank","slots":"x"}')).toBe(null);
  expect(readBank('null')).toBe(null);
  // What a file's slots hold is checked as they are taken in.
  const bank = createBank([{ name: 'x', look: 'nope' }, 7, null, { name: 5, look: A }, { look: B, name: 'n'.repeat(200) }]);
  expect(bank.filled()).toEqual([4, 5]);
  expect(bank.get(4).name).toBe('look 4');
  expect(bank.get(5).name.length).toBe(40);
});

test('a slot another version kept stays kept, though this one cannot put it on', () => {
  // Looks that name only an entry or a preset no longer offered, as an earlier version may
  // have kept them, beside text that is not written as a look at all.
  const old = [{ name: 'pipes', look: 'line=pipes' }, { name: 'sheet', look: 'preset=sheet' }, { name: 'x', look: 'nope' }];
  const bank = createBank(old);
  expect(bank.filled()).toEqual([1, 2]);
  // Written back as they came, so the next save does not lose them.
  expect(createBank(bank.slots()).slots()).toEqual(old.slice(0, 2));
  // A bank's file brings them the same way, but a look kept from now on has to read.
  expect(createBank().merge(old)).toBe(2);
  expect(bank.put(3, 'line=pipes')).toBe(false);
});

test('merging keeps what is there and finds room for the rest', () => {
  const bank = createBank();
  bank.put(1, A, 'mine');
  const taken = bank.merge([{ name: 'theirs', look: B }, { name: 'second', look: B }, null, { name: 'bad', look: '?' }]);
  expect(taken).toBe(2);
  expect(bank.get(1).name).toBe('mine');
  expect(bank.get(2).name).toBe('second');
  expect(bank.get(3).name).toBe('theirs');
  expect(bank.merge('nonsense')).toBe(0);
});

test('preferences come back on the next visit, and a storage that refuses is survived', () => {
  const held = new Map();
  const storage = { getItem: (key) => held.get(key) ?? null, setItem: (key, value) => held.set(key, value) };
  createPrefs(storage).set('locked', ['shape']);
  const next = createPrefs(storage);
  expect(next.get('locked', [])).toEqual(['shape']);
  expect(next.get('missing', 9000)).toBe(9000);
  // Something of another kind than was asked for is not handed back.
  expect(next.get('locked', {})).toEqual({});
  expect(next.get('locked', 'text')).toBe('text');

  const refusing = { getItem: () => { throw new Error('no'); }, setItem: () => { throw new Error('no'); } };
  const prefs = createPrefs(refusing);
  prefs.set('auto', { mode: 'random' });
  expect(prefs.get('auto', {})).toEqual({ mode: 'random' });
  expect(createPrefs(null).get('x', 1)).toBe(1);
  expect(createPrefs({ getItem: () => '[1,2]', setItem() {} }).get('x', 1)).toBe(1);
});
