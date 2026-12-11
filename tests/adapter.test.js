import { expect, test } from 'vitest';
import { dataOf, preferenceOf, readPreference, withPreference, writePreference } from '../desktop/adapter.js';

const EXE = 'C:\\Users\\someone\\AppData\\Local\\Programs\\pulsrweb\\pulsr.exe';
// What `reg query` prints for a value.
const printed = (data) => `\r\nHKEY_CURRENT_USER\\Software\\Microsoft\\DirectX\\UserGpuPreferences\r\n    ${EXE}    REG_SZ    ${data}\r\n\r\n`;

test('the choice is read from a value, and anything else leaves it to Windows', () => {
  expect(preferenceOf('GpuPreference=2;')).toBe(2);
  expect(preferenceOf('AutoHDREnable=0;GpuPreference=1;')).toBe(1);
  expect(preferenceOf('GpuPreference=0;')).toBe(0);
  for (const data of ['', null, undefined, 'AutoHDREnable=0;', 'GpuPreference=7;', 'XGpuPreference=2;']) expect(preferenceOf(data), String(data)).toBe(0);
});

test('setting the choice keeps what else a value holds', () => {
  expect(withPreference('', 2)).toBe('GpuPreference=2;');
  expect(withPreference('GpuPreference=2;', 1)).toBe('GpuPreference=1;');
  expect(withPreference('AutoHDREnable=0;GpuPreference=2;SwapEffectUpgradeEnable=1;', 0)).toBe('AutoHDREnable=0;SwapEffectUpgradeEnable=1;GpuPreference=0;');
});

test('the data is taken from what the registry tool prints', () => {
  expect(dataOf(printed('GpuPreference=2;'))).toBe('GpuPreference=2;');
  expect(dataOf('')).toBe('');
  expect(dataOf(null)).toBe('');
});

test('a program with no value is left to Windows, and a choice is written over what was there', async () => {
  const asked = [];
  let kept = null;
  const run = async (args) => {
    asked.push(args);
    if (args[0] === 'query') return kept === null ? null : printed(kept);
    kept = args[args.indexOf('/d') + 1];
    return 'The operation completed successfully.';
  };
  expect(await readPreference(EXE, run)).toEqual({ data: '', preference: 0 });
  expect(await writePreference(EXE, 2, run)).toBe(true);
  expect(asked.at(-1)).toEqual(['add', 'HKCU\\Software\\Microsoft\\DirectX\\UserGpuPreferences', '/v', EXE, '/t', 'REG_SZ', '/d', 'GpuPreference=2;', '/f']);
  expect(await readPreference(EXE, run)).toEqual({ data: 'GpuPreference=2;', preference: 2 });
  kept = 'AutoHDREnable=0;GpuPreference=2;';
  expect(await writePreference(EXE, 1, run)).toBe(true);
  expect(kept).toBe('AutoHDREnable=0;GpuPreference=1;');
  // A choice Windows does not have is never written, and a tool that fails says so.
  expect(await writePreference(EXE, 5, run)).toBe(false);
  expect(await writePreference(EXE, 2, async () => null)).toBe(false);
});
