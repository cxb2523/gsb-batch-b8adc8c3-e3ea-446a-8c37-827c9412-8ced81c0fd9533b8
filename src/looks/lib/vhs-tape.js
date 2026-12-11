// The tape running in a recorder, as one state: where the counter stands, which way the
// transport is winding (playing, fast forward or rewind), how far into a wind it is, and the
// recorded date and time at that place on the tape. The picture's noise and the recorder's
// lettering are both driven from this, so the counter, the mode lettering and the bars of
// noise can never tell different stories: a wind that ends turns the lettering back to
// PLAY in the same frame its bars fade out, and a counter only counts backwards while the
// lettering says REW.
//
// A drop in the music winds the tape on or back for a moment, each drop the other way from
// the last. While the picture is held still (paused, or less motion asked for) the tape is
// paused with it: nothing advances, and the counter and its stamp stand at the same place
// until the picture moves again. The counter starts part-way into the tape, so a rewind has
// room to count down; should it reach the beginning the tape stops there, as a real one does,
// and the transport goes back to PLAY in that frame rather than showing REW over a counter
// that is not moving.
//
// Plain arithmetic, so it can be tested without a renderer.

// One tape line every LINE CSS pixels: a picture's tape rows follow its height and the
// screen's density. Kept beside the shader's own copy, in src/looks/filter/vhs.js.
export const LINE = 2;

// A wind lasts this long, in seconds, and runs the tape this fast either way; the two
// together are how much tape a wind covers.
export const SEEK_SECONDS = 1.15;
export const SEEK_SPEED = 30;
export const PLAY_SPEED = 1;
// How far into the tape the counter starts, in seconds, counted on from the page's own
// time when the look comes on.
export const TAPE_HEAD = 60;
// The longest step one frame takes, so a stalled frame does not leap the tape.
export const MAX_STEP = 0.25;

const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
const two = (n) => String(n).padStart(2, '0');
const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
// A smooth run from 0 at `from` to 1 at `to`.
export const ramp = (from, to, x) => {
  const t = clamp01((x - from) / (to - from));
  return t * t * (3 - 2 * t);
};

// The tape counter as hours, minutes and seconds: `0:12:34`.
export const counterOf = (seconds) => {
  const s = Math.floor(Math.max(0, seconds));
  return `${Math.floor(s / 3600)}:${two(Math.floor(s / 60) % 60)}:${two(s % 60)}`;
};
// The camcorder's stamp: `2:05 PM` and `NOV.27 2026`.
export const clockOf = (d) => `${d.getHours() % 12 || 12}:${two(d.getMinutes())} ${d.getHours() < 12 ? 'AM' : 'PM'}`;
export const dateOf = (d) => `${MONTHS[d.getMonth()]}.${two(d.getDate())} ${d.getFullYear()}`;

// How many tape lines a picture this tall holds, given the screen's device pixels to CSS
// pixel ratio.
export const tapeLines = ({ height, ratio }) => Math.max(1, Math.round(Math.max(1, height) / (Math.max(1, ratio) * LINE)));
// The centre of the `spot`-th tape line, as a share of the picture's height, so a band of
// tracking sits on a tape line and moves with the rows when the picture is resized.
export const bandCentre = (spot, lines) => {
  const index = Math.min(Math.max(0, lines - 1), Math.floor(clamp01(spot) * lines));
  return (index + 0.5) / Math.max(1, lines);
};
// The bars' strength at `seekFor` seconds into a wind. They are there from the wind's first
// frame, so the lettering never says FF or REW over a picture with no bars in it, and they
// fade out so they are gone by the time the lettering says PLAY again.
export const barsAt = (seekFor) => (seekFor < 0 || seekFor >= SEEK_SECONDS ? 0 : (0.12 + 0.88 * ramp(0, 0.08, seekFor)) * (1 - ramp(SEEK_SECONDS - 0.3, SEEK_SECONDS, seekFor)));

// The tape's state, as plain numbers. `tape` is the tape's own seconds, `clock` how long it
// has run, `seekFor` seconds into a wind (-1 between winds), `seek` how strongly a wind
// shows in the picture (0 to 1), `way` 1 while winding on and -1 back, `seekClock` seconds
// into the wind for the bars to travel by.
export function createTape({ epoch = null, head = TAPE_HEAD } = {}) {
  let tape = null;
  let seekFor = -1;
  let forward = false;
  let clock = 0;
  let epochMs = epoch;

  const state = {
    seconds: 0,
    tape: 0,
    seekFor: -1,
    forward: false,
    mode: 'PLAY ▶',
    seek: 0,
    way: 1,
    seekClock: 0,
    clock: 0,
  };

  // The counter starts part-way into the tape, at the page's own time. The stamp is the
  // date and time at that place on the tape: it starts at the clock the page came on at,
  // and runs with the counter, back as well as on.
  function begin(seconds) {
    if (tape !== null) return;
    tape = head + Math.max(0, seconds);
    if (epochMs === null) epochMs = Date.now() - tape * 1000;
  }

  // A drop: the transport winds on or back, the other way from the last. Nothing happens
  // while a wind is still running, or while the picture is held.
  function drop(still = false) {
    if (still || seekFor >= 0) return false;
    forward = !forward;
    seekFor = 0;
    return true;
  }

  // Brings the tape up to the frame's time. `dt` is the frame's length in seconds, and
  // `still` says the picture is held, when the tape is held with it.
  function tick({ seconds, dt, still = false }) {
    begin(seconds);
    const step = still ? 0 : Math.min(Math.max(dt, 0), MAX_STEP);
    let winding = seekFor >= 0;
    if (winding) seekFor += step;
    let next = tape + step * (winding ? (forward ? SEEK_SPEED : -SEEK_SPEED) : PLAY_SPEED);
    // A tape wound back to its beginning stops there, and the transport says so this frame.
    if (next < 0) {
      next = 0;
      if (winding) {
        winding = false;
        seekFor = -1;
      }
    }
    if (winding && seekFor >= SEEK_SECONDS) {
      winding = false;
      seekFor = -1;
    }
    tape = next;
    clock += step;

    state.seconds = seconds;
    state.tape = tape;
    state.seekFor = seekFor;
    state.forward = forward;
    state.seek = winding ? barsAt(seekFor) : 0;
    state.way = forward ? 1 : -1;
    state.seekClock = winding ? seekFor : 0;
    state.clock = clock;
    state.mode = winding ? (forward ? 'FF ▶▶' : 'REW ◀◀') : 'PLAY ▶';
    return state;
  }

  // The recorder's lettering, made again only when the counter's second or the mode
  // changes: the four lines, in the order the corners are written in. The clock is the
  // tape's own recorded time, so it tells the same story as the counter it sits beside.
  let cacheSecond = -1;
  let cacheMode = '';
  let cached = null;
  let cacheKey = '';
  function lines() {
    const second = Math.floor(tape ?? 0);
    if (cached === null || second !== cacheSecond || state.mode !== cacheMode) {
      cacheSecond = second;
      cacheMode = state.mode;
      const stamp = new Date(epochMs + tape * 1000);
      cached = [state.mode, counterOf(second), clockOf(stamp), dateOf(stamp)];
      cacheKey = cached.join('|');
    }
    return cached;
  }
  // The lettering as it would be written, for telling when it needs writing again.
  const signature = () => (lines(), cacheKey);

  return { drop, tick, lines, signature, state };
}
