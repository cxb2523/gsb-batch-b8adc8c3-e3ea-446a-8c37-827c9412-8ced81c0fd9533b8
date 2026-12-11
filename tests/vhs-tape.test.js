import { describe, expect, it } from 'vitest';
import { MAX_STEP, SEEK_SPEED, SEEK_SECONDS, TAPE_HEAD, bandCentre, barsAt, counterOf, createTape, tapeLines } from '../src/looks/lib/vhs-tape.js';

const STEP = 1 / 60;
// Runs the tape for `seconds` from a clock, feeding it frames and collecting what it said.
// The first frame has no length behind it, as the page's first frame has not.
function play(tape, from, seconds, { still = false, step = STEP } = {}) {
  const seen = [{ ...tape.tick({ seconds: from, dt: 0, still }) }];
  for (let t = step; t <= seconds + 1e-9; t += step) seen.push({ ...tape.tick({ seconds: from + t, dt: step, still }) });
  return seen;
}

describe('the tape', () => {
  it('plays forward from a part-way start', () => {
    const tape = createTape({ epoch: Date.UTC(2026, 10, 27, 19, 5) });
    const seen = play(tape, 0, 2);
    const last = seen.at(-1);
    expect(last.mode).toBe('PLAY ▶');
    expect(last.tape).toBeCloseTo(TAPE_HEAD + 2, 5);
    expect(last.seek).toBe(0);
  });

  it('counts the stamp from where the tape stands, so it runs with the counter', () => {
    const epoch = Date.UTC(2026, 10, 27, 19, 5);
    const tape = createTape({ epoch });
    play(tape, 0, 61);
    const [, counter, clock, date] = tape.lines();
    const second = Math.floor(tape.state.tape);
    expect(counter).toBe(counterOf(second));
    const stamp = new Date(epoch + second * 1000);
    expect(clock).toBe(`${stamp.getHours() % 12 || 12}:${String(stamp.getMinutes()).padStart(2, '0')} ${stamp.getHours() < 12 ? 'AM' : 'PM'}`);
    expect(date).toBe(`NOV.${String(stamp.getDate()).padStart(2, '0')} ${stamp.getFullYear()}`);
    // Winding back, the stamp goes back with the counter: the same story, told twice.
    tape.drop();
    play(tape, 61, 0.2);
    expect(tape.state.mode).toBe('FF ▶▶');
    tape.drop();
    const back = play(tape, 61.2, SEEK_SECONDS);
    const [then] = [back.at(-1)];
    expect(then.tape).toBeLessThan(second + 61);
    const [, counterBack, clockBack] = tape.lines();
    const backSecond = Math.floor(tape.state.tape);
    expect(counterBack).toBe(counterOf(backSecond));
    expect(clockBack).toBe(`${new Date(epoch + backSecond * 1000).getHours() % 12 || 12}:${String(new Date(epoch + backSecond * 1000).getMinutes()).padStart(2, '0')} ${new Date(epoch + backSecond * 1000).getHours() < 12 ? 'AM' : 'PM'}`);
  });

  it('winds on with its lettering, then back, and each wind leaves the lettering at PLAY', () => {
    const tape = createTape({ epoch: 0, head: 600 });
    play(tape, 0, 0.5);
    expect(tape.drop()).toBe(true);
    const on = play(tape, 0.5, SEEK_SECONDS + 0.1);
    expect(on[0].mode).toBe('FF ▶▶');
    expect(on[1].tape).toBeGreaterThan(600.5);
    // The bars fade out in the same frame the lettering says PLAY.
    for (const frame of on) expect(frame.seek > 0 === frame.mode.startsWith('FF'), `${frame.mode} ${frame.seek}`).toBe(true);
    const after = on.at(-1);
    expect(after.mode).toBe('PLAY ▶');
    expect(after.seek).toBe(0);

    // Each drop winds the other way from the last: this one goes back, counting down.
    tape.drop();
    const back = play(tape, 0.5 + SEEK_SECONDS + 0.1, SEEK_SECONDS + 0.1);
    expect(back[0].mode).toBe('REW ◀◀');
    expect(back[1].tape).toBeLessThan(after.tape);
    expect(back.at(-1).mode).toBe('PLAY ▶');
    expect(back.at(-1).tape).toBeLessThan(after.tape);
  });

  it('never shows REW over a counter that is not going back, nor FF over one standing still', () => {
    const tape = createTape({ epoch: 0, head: 601 });
    play(tape, 0, 0.2);
    tape.drop();
    for (let i = 0; i < 4; i++) {
      const before = tape.state.tape;
      const state = tape.tick({ seconds: 0.2 + i * 0.05, dt: 0.05 });
      if (state.mode === 'FF ▶▶') expect(state.tape).toBeGreaterThan(before);
      if (state.mode === 'REW ◀◀') expect(state.tape).toBeLessThan(before);
      if (state.mode === 'PLAY ▶') expect(state.tape).toBeGreaterThan(before);
    }
  });

  it('holds with the picture: a paused tape advances neither its counter nor its stamp', () => {
    const tape = createTape({ epoch: 0, head: 100 });
    play(tape, 0, 1);
    const held = play(tape, 1, 3, { still: true });
    const before = { tape: held[0].tape, clock: held[0].clock, signature: tape.signature() };
    const after = { tape: held.at(-1).tape, clock: held.at(-1).clock, signature: tape.signature() };
    expect(after.tape).toBe(before.tape);
    expect(after.clock).toBe(before.clock);
    expect(after.signature).toBe(before.signature);
    // Carrying on, it goes on from where it was held.
    const on = play(tape, 4, 1);
    expect(on.at(-1).tape).toBeCloseTo(before.tape + 1, 5);
  });

  it('a drop while the picture is held is no wind at all', () => {
    const tape = createTape({ epoch: 0, head: 100 });
    play(tape, 0, 0.5);
    expect(tape.drop(true)).toBe(false);
    expect(tape.state.mode).toBe('PLAY ▶');
    expect(tape.tick({ seconds: 0.5, dt: STEP, still: true }).seek).toBe(0);
  });

  it('the lettering is made again exactly when its second or its mode changes', () => {
    const tape = createTape({ epoch: 0, head: 100.5 });
    play(tape, 0, 0.2);
    const played = tape.signature();
    // Within the same second, nothing is made again.
    play(tape, 0.2, 0.1);
    expect(tape.signature()).toBe(played);
    tape.drop();
    const winding = tape.tick({ seconds: 1.1, dt: STEP });
    expect(winding.mode).toBe('FF ▶▶');
    expect(tape.signature()).not.toBe(played);
    // The counter's second changing is a change too.
    const second = tape.signature();
    play(tape, 1.1, 1.2);
    expect(tape.signature()).not.toBe(second);
  });

  it('a long run of winds does not drift the counter or grow what it holds', () => {
    const tape = createTape({ epoch: 0, head: 1e6 });
    play(tape, 0, 1);
    const start = tape.state.tape;
    let clock = 1;
    // Hundreds of winds, each the other way. Both directions wind the same length of tape,
    // so with no playing between them the counter comes back to where it was: nothing
    // accumulates, however many winds run.
    for (let i = 0; i < 300; i++) {
      tape.drop();
      play(tape, clock, SEEK_SECONDS);
      clock += SEEK_SECONDS;
    }
    expect(tape.state.tape).toBeCloseTo(start, 5);
    expect(tape.state.clock - 1).toBeCloseTo(300 * SEEK_SECONDS, 5);
    // The state is a fixed set of numbers, not a growing log.
    expect(Object.keys(tape.state).sort()).toEqual(['clock', 'forward', 'mode', 'seconds', 'seek', 'seekClock', 'seekFor', 'tape', 'way']);
  });

  it('a stalled frame moves the tape on by no more than the longest step', () => {
    const tape = createTape({ epoch: 0, head: 100 });
    play(tape, 0, 0.5);
    const before = tape.state.tape;
    tape.drop();
    tape.tick({ seconds: 5, dt: 10 });
    expect(tape.state.tape - before).toBeLessThanOrEqual(SEEK_SPEED * MAX_STEP + 1e-9);
  });
});

describe('the tape rows and the tracking band', () => {
  it('a picture twice as tall holds twice the tape lines', () => {
    expect(tapeLines({ height: 720, ratio: 1 })).toBe(360);
    expect(tapeLines({ height: 1440, ratio: 1 })).toBe(720);
    // Denser pixels mean more rows, but the same number of CSS pixels.
    expect(tapeLines({ height: 1440, ratio: 2 })).toBe(360);
  });

  it('the band sits at the middle of a tape line wherever the rows put it', () => {
    for (const rows of [90, 360, 721, 1440]) {
      for (const spot of [0, 0.2, 0.5, 0.999, 1]) {
        const centre = bandCentre(spot, rows);
        const line = Math.floor(centre * rows);
        expect(centre).toBeCloseTo((line + 0.5) / rows, 10);
        expect(centre).toBeGreaterThanOrEqual(0);
        expect(centre).toBeLessThan(1);
      }
    }
    // The same share of the height lands on proportionally the same line at any row count.
    expect(bandCentre(0.5, 100)).toBeCloseTo(0.505);
  });

  it('the bars show whenever the lettering says a wind, and are gone by the time it ends', () => {
    expect(barsAt(-1)).toBe(0);
    expect(barsAt(SEEK_SECONDS)).toBe(0);
    expect(barsAt(SEEK_SECONDS + 0.1)).toBe(0);
    expect(barsAt(SEEK_SECONDS / 2)).toBeGreaterThan(0.5);
    // The wind's first frame already shows bars, so FF is never over a picture without them.
    expect(barsAt(0)).toBeGreaterThan(0.1);
  });
});
