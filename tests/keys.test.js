import { expect, test } from 'vitest';
import { readFileSync } from 'node:fs';
import { ARROWS_OWNED, FIELD, QUIET_KEYS, arrowsOwned, fieldOwns, keyAction } from '../src/control/keys.js';

const plain = { takes: false, inspect: false };
const k = (key, extra = {}) => keyAction({ key, code: '', shiftKey: false, ...extra }, plain);

test('each key gives the action it gives today', () => {
  expect(k('r')).toBe('roll');
  expect(k('R', { shiftKey: true })).toBe('back');
  expect(k('f')).toBe('full screen');
  expect(k('F', { shiftKey: true })).toBe('clear');
  expect(k('m')).toBe('tap');
  expect(k('M', { shiftKey: true })).toBe('tap off');
  expect(k('x')).toBe('blackout');
  expect(k('z')).toBe('freeze');
  expect(k('[')).toBe('slot previous');
  expect(k('ArrowRight')).toBe('slot next');
  expect(k('ArrowUp')).toBe('step:-1');
  expect(k('3', { code: 'Digit3' })).toBe('slot:3');
  expect(k('#', { code: 'Digit3', shiftKey: true })).toBe('keep:3');
  expect(k('0', { code: 'Digit0' })).toBe('slot:10');
  expect(k('c')).toBe(null);
  expect(keyAction({ key: 'c', code: '', shiftKey: false }, { takes: true, inspect: true })).toBe('take');
  expect(k('w')).toBe(null);
});

test('flag keys and the quiet letters follow the flags', () => {
  expect(keyAction({ key: 'C', code: '', shiftKey: true }, { takes: true })).toBe('portrait');
  expect(keyAction({ key: 'w', code: '', shiftKey: false }, { inspect: true })).toBe('sheet view');
  // Shift+O switches to and from output mode where it is offered, and otherwise opens files as O does.
  expect(keyAction({ key: 'O', code: '', shiftKey: true }, { output: true })).toBe('output mode');
  expect(keyAction({ key: 'o', code: '', shiftKey: false }, { output: true })).toBe('open files');
  expect(keyAction({ key: 'O', code: '', shiftKey: true }, plain)).toBe('open files');
  expect(QUIET_KEYS(true, true)).toBe('rxzmcw[]');
  expect(QUIET_KEYS(false, true)).toBe('rxzmw[]');
  expect(QUIET_KEYS(false, false)).toBe('rxzm[]');
});

test('a key typed into a field is the field\'s', () => {
  const el = (sel) => ({ closest: (q) => (q.split(',').some((part) => part.trim() === sel) ? {} : null) });
  expect(FIELD).toContain('textarea');
  expect(fieldOwns(el('textarea'))).toBe(true);
  expect(fieldOwns(el('input:not([type="checkbox"])'))).toBe(true);
  expect(fieldOwns(el('[contenteditable]'))).toBe(true);
  expect(fieldOwns({ closest: () => null })).toBe(false);
  expect(fieldOwns(null)).toBe(false);
});

// A stand-in for an element that matches the selectors in `own`, as Element.closest does.
const inside = (...own) => ({ closest: (wanted) => (wanted.split(',').map((w) => w.trim()).some((w) => own.includes(w)) ? {} : null) });

test('the arrows belong to a list, a menu and a slider, in the single window and the desk alike', () => {
  expect(ARROWS_OWNED).toBe('select, menu, .tp-sldv_t');
  for (const own of ['select', 'menu', '.tp-sldv_t']) expect(arrowsOwned(inside(own)), own).toBe(true);
  for (const own of ['button', 'input:not([type="checkbox"])', '[contenteditable]']) expect(arrowsOwned(inside(own)), own).toBe(false);
  expect(arrowsOwned(undefined)).toBe(false);
  expect(arrowsOwned({})).toBe(false);
  // Both windows read the one test, so they cannot disagree.
  for (const file of ['../src/main.js', '../src/desk/keys.js']) {
    const source = readFileSync(new URL(file, import.meta.url), 'utf8');
    expect(source, file).toMatch(/arrowsOwned\(/);
    expect(source, file).not.toMatch(/'select, menu/);
  }
});
