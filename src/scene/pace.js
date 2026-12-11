// Keeps the picture moving. Looks are put together freely, and some combinations ask more
// of the graphics card than it can do in a frame at the screen's full resolution. This
// watches how long frames take and says what share of the full resolution to draw at: 1
// until a look runs under 60 frames a second, then less, since most of a frame's cost is
// paid per pixel. It only ever goes down while a look is on, so it cannot hunt back and
// forth; `reset` puts it back to full for the next look.

// Frames slower than this, in ms, are what it acts on: under 60 a second, whose frames take
// 16.7, with room for a clock that wobbles. A screen that goes faster is left to: a look
// that keeps up with 60 is not made smaller to reach 120.
const SLOW_MS = 18;
// A screen may itself be slower than 60 a second (50 and 48 exist), which is not a look
// being slow. The quickest pace seen is taken for the screen's, as far as the slowest of
// those, and frames have to be this many times longer than it to count as slow.
const SLOWEST_SCREEN_MS = 1000 / 48;
const OVER_SCREEN = 1.3;
// What it aims a slow look's frames at, with room to spare under a 60 a second screen's.
const AIM_MS = 14;
// The least share of the full resolution, each way.
export const LEAST_SCALE = 0.5;
// A frame this long is a stall (a look being built, a tab coming back), not a pace.
const STALL_MS = 250;
// Frames left out after a change, while the new look or size settles, and frames judged
// together after that.
const SETTLE = 8;
const JUDGED = 12;
// A change smaller than this is not worth resizing everything for.
const WORTH = 0.06;

export function createPace() {
  let scale = 1;
  let skip = SETTLE;
  let times = [];
  // The quickest middle frame time seen, at any scale and under any look.
  let quickest = Infinity;

  // Takes one frame's time in ms. Returns the new scale if it has changed, else null.
  function feed(ms) {
    if (!(ms > 0) || ms > STALL_MS) return null;
    if (skip > 0) {
      skip -= 1;
      return null;
    }
    times.push(ms);
    if (times.length < JUDGED) return null;
    const middle = [...times].sort((a, b) => a - b)[JUDGED >> 1];
    times = [];
    quickest = Math.min(quickest, middle);
    const slow = Math.max(SLOW_MS, Math.min(quickest, SLOWEST_SCREEN_MS) * OVER_SCREEN);
    if (middle <= slow || scale <= LEAST_SCALE) return null;
    // The pixels drawn go with the square of the scale.
    const next = Math.max(LEAST_SCALE, scale * Math.sqrt(AIM_MS / middle));
    if (scale - next < WORTH) return null;
    scale = next;
    skip = SETTLE;
    return scale;
  }

  // Back to full resolution, for a new look. Returns whether the scale has changed.
  function reset() {
    const changed = scale !== 1;
    scale = 1;
    skip = SETTLE;
    times = [];
    return changed;
  }

  return { feed, reset, get scale() { return scale; } };
}
