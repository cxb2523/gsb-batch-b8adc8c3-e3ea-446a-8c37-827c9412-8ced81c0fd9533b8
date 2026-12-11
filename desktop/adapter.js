// Which graphics adapter Windows runs the app on, where a computer has two (a laptop's
// integrated one and a discrete card). Windows keeps that choice for each program, by the
// path of its .exe, as Settings > System > Display > Graphics shows it; this reads and
// sets the app's own.
//
// It matters because Spout hands the picture over as a texture on the adapter that made
// it: a receiver running on the other adapter lists the sender and gets no picture.

import { execFile } from 'node:child_process';
import path from 'node:path';

// Where Windows keeps the choice for this user: a value named for each program's path,
// holding settings such as "GpuPreference=2;".
const KEY = 'HKCU\\Software\\Microsoft\\DirectX\\UserGpuPreferences';

// The choices, as Windows numbers them.
export const DECIDED_BY_WINDOWS = 0;
export const POWER_SAVING = 1;
export const HIGH_PERFORMANCE = 2;
export const PREFERENCES = [DECIDED_BY_WINDOWS, POWER_SAVING, HIGH_PERFORMANCE];

// The choice in a value's `data`; one that says nothing of it leaves it to Windows.
export function preferenceOf(data) {
  const found = /(?:^|;)\s*GpuPreference=(\d+)\s*(?:;|$)/i.exec(data ?? '');
  const preference = found ? Number(found[1]) : DECIDED_BY_WINDOWS;
  return PREFERENCES.includes(preference) ? preference : DECIDED_BY_WINDOWS;
}

// `data` with the choice set to `preference`, and whatever else it holds kept.
export function withPreference(data, preference) {
  const others = (data ?? '').split(';').map((part) => part.trim()).filter((part) => part && !/^GpuPreference=/i.test(part));
  return `${[...others, `GpuPreference=${preference}`].join(';')};`;
}

// The data of the one value `reg query` printed, or '' if it printed none.
export function dataOf(printed) {
  const found = /\sREG_SZ\s+(.*)$/m.exec(printed ?? '');
  return found ? found[1].trim() : '';
}

// Runs Windows' registry tool with `args`. Resolves to what it printed, or to null if it
// failed, as it does for a value that is not there.
function reg(args) {
  const tool = path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'reg.exe');
  return new Promise((resolve) => {
    execFile(tool, args, { windowsHide: true }, (error, printed) => resolve(error ? null : printed));
  });
}

// Resolves to the choice kept for the program at `exe`, as { data, preference }.
export async function readPreference(exe, run = reg) {
  const data = dataOf(await run(['query', KEY, '/v', exe]));
  return { data, preference: preferenceOf(data) };
}

// Keeps `preference` for the program at `exe`, which takes it the next time it starts.
// Resolves to whether it was kept.
export async function writePreference(exe, preference, run = reg) {
  if (!PREFERENCES.includes(preference)) return false;
  const { data } = await readPreference(exe, run);
  return (await run(['add', KEY, '/v', exe, '/t', 'REG_SZ', '/d', withPreference(data, preference), '/f'])) !== null;
}
