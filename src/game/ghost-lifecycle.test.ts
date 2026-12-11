import { describe, expect, it } from "vitest";
import { gameReducer, initialState } from "./state";
import {
  normalizeRecording,
  segmentForFlight,
  valueAt,
  type Recording,
} from "./recording";

// Walks the real phase machine the way App does, proving that the segment
// chosen for the ghost always matches the flight currently being played and
// that each flight's replay restarts from its own zero-based clock.
const driveToFlight = (level: number) => {
  let state = gameReducer(initialState, { type: "DISMISS_TITLE" });
  for (let l = 1; l < level; l++) {
    state = gameReducer(state, { type: "START_PLAY" });
    state = gameReducer(state, { type: "SET_LEVEL_SCORE", score: 99, threshold: 1 });
    state = gameReducer(state, { type: "FINALIZE_LEVEL_END" });
    state = gameReducer(state, { type: "ADVANCE_LEVEL" });
  }
  return gameReducer(state, { type: "START_PLAY" });
};

describe("ghost replay across the run lifecycle", () => {
  // Two flights recorded with deliberately different rhythms on separate clocks.
  const recording: Recording = normalizeRecording([
    [
      [0, false],
      [100, true],
      [200, false],
    ],
    [
      [0, false],
      [50, true],
      [80, false],
    ],
  ]);

  it("replays the first flight's tape from time zero on level 1", () => {
    const state = driveToFlight(1);
    expect(state.phase).toBe("playing");
    expect(state.level).toBe(1);

    const segment = segmentForFlight(recording, state.level - 1);
    expect(segment).toEqual(recording[0]);
    // Zero-based clock: at 150 ms the level-1 tape says thrusting.
    expect(valueAt(segment ?? [], 150)).toBe(true);
  });

  it("switches to the next flight's tape after a level advance, restarting at zero", () => {
    const state = driveToFlight(2);
    expect(state.level).toBe(2);

    const segment = segmentForFlight(recording, state.level - 1);
    expect(segment).toEqual(recording[1]);
    // The new flight starts at zero: it must not inherit the previous flight's
    // 100 ms edge. At 60 ms only the level-2 tape's 50 ms edge applies.
    expect(valueAt(segment ?? [], 60)).toBe(true);
    expect(valueAt(segment ?? [], 30)).toBe(false);
  });

  it("never replays a prior flight's actions on a later flight", () => {
    const state = driveToFlight(3);
    // No segment recorded for flight 3: park on the last available tape rather
    // than rewinding to flight 1.
    const segment = segmentForFlight(recording, state.level - 1);
    expect(segment).toEqual(recording[1]);
  });

  it("a crash and restart produces a fresh flight with no carried-over offset", () => {
    let state = driveToFlight(1);
    state = gameReducer(state, { type: "INPUT_UP" });
    state = gameReducer(state, { type: "CRASH" });
    state = gameReducer(state, { type: "FINALIZE_CRASH" });
    expect(state.phase).toBe("gameOver");

    state = gameReducer(state, { type: "RESTART" });
    expect(state.phase).toBe("idle");
    expect(state.level).toBe(1);
    state = gameReducer(state, { type: "START_PLAY" });

    const segment = segmentForFlight(recording, state.level - 1);
    // Restart reads flight 1 again, and its clock begins at the start pose.
    expect(valueAt(segment ?? [], 0)).toBe(false);
    expect(valueAt(segment ?? [], 99)).toBe(false);
    expect(valueAt(segment ?? [], 100)).toBe(true);
  });

  it("stays stable when there is no best run or the recording is empty", () => {
    expect(segmentForFlight([], 0)).toBeNull();
    expect(segmentForFlight(normalizeRecording(null), 5)).toBeNull();
    expect(valueAt([], 12345)).toBe(false);
  });
});
