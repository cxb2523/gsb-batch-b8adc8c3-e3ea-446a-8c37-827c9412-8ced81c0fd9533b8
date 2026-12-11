// Which way the desktop app opens, kept between runs in a small file in its user data
// folder: `single`, the one window showing everything, or `output`, where a hidden page
// sends the picture to other software and a desk window holds the controls. The file also
// keeps the output size and where the desk was last left.

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { sizeOf } from './sizes.js';

export const MODE_FILE = 'pulsr-mode.json';

// The systems output mode is offered on: the Mac, where the picture goes out through Syphon,
// and Windows, where it goes out through Spout.
export const OFFERED = ['darwin', 'win32'];

export const offered = (platform) => OFFERED.includes(platform);

// What carries the picture to other software on a system, as it is written in a sentence.
export const senderName = (platform) => (platform === 'win32' ? 'Spout' : 'Syphon');

// Whether a system lists only one sender under a name. Spout does, and gives a second
// sender of a name that is taken another one ("pulsr_1"); Syphon lets any number share one.
export const oneOfAName = (platform) => platform === 'win32';

const MODES = ['single', 'output'];

// A window's place, if it is one: four whole numbers, with some size to it.
function boundsOf(value) {
  if (!value || typeof value !== 'object') return null;
  const { x, y, width, height } = value;
  if (![x, y, width, height].every(Number.isInteger) || width <= 0 || height <= 0) return null;
  return { x, y, width, height };
}

// What the file says, with anything missing, broken or unknown read as the default. Never
// throws: a file that cannot be read opens the single window.
export function readMode(dir) {
  let kept = null;
  try {
    kept = JSON.parse(readFileSync(path.join(dir, MODE_FILE), 'utf8'));
  } catch {
    kept = null;
  }
  if (!kept || typeof kept !== 'object' || Array.isArray(kept)) kept = {};
  return {
    mode: MODES.includes(kept.mode) ? kept.mode : 'single',
    size: sizeOf(kept.size).name,
    desk: boundsOf(kept.desk),
  };
}

// Keeps `change` (any of mode, size and desk) over what the file already says. A file that
// cannot be written is let go: the app works the same, and only forgets.
export function writeMode(dir, change) {
  const next = { ...readMode(dir), ...change };
  try {
    mkdirSync(dir, { recursive: true });
    writeFileSync(path.join(dir, MODE_FILE), `${JSON.stringify(next, null, 2)}\n`);
  } catch (error) {
    console.warn(`pulsr: the mode could not be kept: ${error.message}`);
  }
  return next;
}
