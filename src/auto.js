// Changing the look unasked: a count of seconds or of beats that comes due every so often.
// What happens when it does is the page's business: a look at random, or the bank's next slot.

export const AUTO_MODES = ['off', 'random', 'bank'];
export const AUTO_UNITS = ['seconds', 'beats'];
export const AUTO_DEFAULT = { mode: 'off', every: 20, unit: 'seconds' };
export const AUTO_EVERY = { min: 1, max: 600, step: 1 };

// A setup read from storage, with anything it does not hold, or holds wrongly, as the default.
export function readAuto(given) {
  const auto = { ...AUTO_DEFAULT };
  if (!given || typeof given !== 'object') return auto;
  if (AUTO_MODES.includes(given.mode)) auto.mode = given.mode;
  if (AUTO_UNITS.includes(given.unit)) auto.unit = given.unit;
  if (Number.isFinite(given.every)) auto.every = Math.min(AUTO_EVERY.max, Math.max(AUTO_EVERY.min, Math.round(given.every)));
  return auto;
}

// How long before a change is due the page is told one is coming, so that it can make the
// next look ready: in seconds, and in beats.
export const AUTO_LEAD = { seconds: 3, beats: 4 };
// The longest a change that is due waits for its look to be made ready, in seconds.
export const AUTO_MOST_HELD = 4;

export function createAuto() {
  let waited = 0;
  let lastBeats = null;
  // Seconds a change has been due and held back.
  let held = 0;

  // Starts the count again, as after a change made by hand. Beats that went by while
  // nothing was counting are not counted afterwards.
  function reset() {
    waited = 0;
    lastBeats = null;
    held = 0;
  }

  // Called once a frame: `dt` seconds have passed and `beats` is the count of beats so
  // far. Nothing is counted while no sound is heard, so silence does not use up a turn.
  // Returns whether a change is due. A change that is due while `ready` is false is held
  // back, a frame at a time, until it is true or the wait has gone on too long.
  function tick({ every, unit, dt, beats, heard, ready = true }) {
    const since = lastBeats === null ? 0 : Math.max(beats - lastBeats, 0);
    lastBeats = beats;
    if (!heard) return false;
    waited += unit === 'beats' ? since : dt;
    if (waited < every) return false;
    if (!ready && held < AUTO_MOST_HELD) {
      held += dt;
      return false;
    }
    waited = 0;
    held = 0;
    return true;
  }

  // Whether the next change is close enough to get ready for.
  function soon({ every, unit }) {
    return waited >= every - AUTO_LEAD[unit];
  }

  return { tick, reset, soon };
}
