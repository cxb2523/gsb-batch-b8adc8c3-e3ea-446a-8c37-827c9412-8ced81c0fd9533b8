// The run of the note highway: how far its board has scrolled. A scene is built again at
// every change of line, tint, sky or palette, and once more for a look made ahead, while
// the things in it live on; so this is not kept in the scene's build. There is one run,
// for as long as the scene is on: whatever draws the highway reads these uniforms, and
// whatever moves it on calls `advance` with the time, which does nothing if the run is
// already at that time, so the scene, its gems and a look being rehearsed may all call it.
// A stretch with no advance (a hidden page, a stalled frame) is a pause: the run goes on
// from where it was. `restart` starts it again, for a scene that has just been entered.
import { uniform } from 'three/tsl';
import { LANES, LEAD_IN, LEAST, SCROLL, WRAP } from './frets.js';

// A gap between advances longer than this is a pause, in seconds; and the longest step a
// single advance takes, so a slow frame does not leap.
export const PAUSE_SEC = 1;
export const DT_MOST = 0.25;

// What the highway's materials read. `travel` is the scroll, wrapped; `long` how far the
// board runs back from the strike line; `flashes` each lane's target flashing as a gem
// reaches it, 1 falling to 0.
export const run = {
  travel: uniform(0),
  long: uniform(LEAST),
  flashes: Array.from({ length: LANES }, () => uniform(0)),
};

// The same as plain numbers, for ordinary code: `total` is the scroll since the run
// began, never wrapped, and `dt` the seconds the last advance moved on by.
export const now = { total: 0, long: LEAST, dt: 0 };

// The time of the last advance, or null before the first of a run.
let last = null;

// Starts the run again from nothing at the next advance.
export function restart() {
  last = null;
}

// Brings the run up to the time `seconds`. `rows`, `spacing` and `speed` are the ridge's
// settings.
export function advance(seconds, { rows, spacing, speed }) {
  if (seconds === last) return;
  const fresh = last === null;
  const paused = !fresh && (seconds < last || seconds - last > PAUSE_SEC);
  const dt = fresh || paused ? 0 : Math.min(seconds - last, DT_MOST);
  last = seconds;
  if (fresh) {
    now.total = 0;
    for (const flash of run.flashes) flash.value = 0;
  }
  now.dt = dt;
  now.total += dt * speed * spacing * SCROLL;
  now.long = Math.max(rows * spacing + LEAD_IN, LEAST);
  run.travel.value = now.total % WRAP;
  run.long.value = now.long;
}
