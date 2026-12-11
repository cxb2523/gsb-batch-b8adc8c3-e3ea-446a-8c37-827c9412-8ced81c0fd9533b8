// Recorded takes, kept in a folder of their own: the video and, beside it, a text file
// with the look it was recorded with, so the look can be put on again or shared.

import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

const ENDINGS = new Set(['mp4', 'webm']);
// A name the page gives is kept to letters, numbers and a few marks, so it cannot lead
// out of the folder.
const SAFE = /^[\p{L}\p{N}_-]{1,120}$/u;
// The most a take may weigh: about an hour and a half at the rate the page records at.
const MOST_BYTES = 16 * 1024 ** 3;

// Writes `take` ({ bytes, name, ending, text }) into `folder`. Resolves to { ok, path },
// or { ok: false, why } for a take that is not one.
export async function keepTake(folder, take) {
  const { bytes, name, ending, text } = take ?? {};
  if (typeof name !== 'string' || !SAFE.test(name)) return { ok: false, why: 'a bad name' };
  if (!ENDINGS.has(ending)) return { ok: false, why: 'a bad kind of video' };
  const data = bytes instanceof ArrayBuffer ? new Uint8Array(bytes) : ArrayBuffer.isView(bytes) ? bytes : null;
  if (!data || data.byteLength === 0 || data.byteLength > MOST_BYTES) return { ok: false, why: 'an empty take' };
  await mkdir(folder, { recursive: true });
  const video = path.join(folder, `${name}.${ending}`);
  await writeFile(video, data);
  if (typeof text === 'string' && text) await writeFile(path.join(folder, `${name}.txt`), text);
  return { ok: true, path: video };
}
