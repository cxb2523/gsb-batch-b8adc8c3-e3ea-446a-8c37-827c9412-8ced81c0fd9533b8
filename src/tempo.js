// Tap tempo: the pace of a run of taps, for beats kept by hand in place of the ones heard
// in the music. Plain arithmetic on the times of the taps, so it can be tested as it is.

// A tap this many seconds after the one before starts a new run.
export const TAP_GAP = 2;
// The pace is taken over this many of a run's latest taps.
export const TAPS = 8;
// The shortest and longest a beat may be, in seconds: 240 and 30 beats a minute.
export const PERIODS = [0.25, 2];

export function createTaps() {
  // When each tap of the run was, in seconds, oldest first.
  let run = [];

  // A tap at `at` seconds. Returns the seconds from one beat to the next that the run
  // gives so far, or null for the first tap of a run, which has no pace yet.
  function tap(at) {
    if (run.length && (at <= run.at(-1) || at - run.at(-1) > TAP_GAP)) run = [];
    run.push(at);
    if (run.length > TAPS) run.shift();
    if (run.length < 2) return null;
    // The mean of the gaps between the taps, which is the run's length over its gaps.
    const period = (run.at(-1) - run[0]) / (run.length - 1);
    return Math.min(PERIODS[1], Math.max(PERIODS[0], period));
  }

  // Forgets the run, so the next tap starts another.
  function reset() {
    run = [];
  }

  return { tap, reset };
}
