import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  createRemoteLeaderboard,
  localLeaderboard,
  type RunWithRecording,
} from "./leaderboard";

const RUNS_KEY = "flappin-ufo:runs";

const writeRuns = (runs: unknown[]) =>
  localStorage.setItem(RUNS_KEY, JSON.stringify(runs));

describe("localLeaderboard", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it("returns null when no run has been recorded", async () => {
    expect(await localLeaderboard.bestRunWithRecording()).toBeNull();
  });

  it("normalises a legacy flat tape into a single-flight recording", async () => {
    const legacy = {
      id: "old",
      name: "veteran",
      score: 5,
      level: 1,
      createdAt: 1,
      recording: [
        [0, false],
        [120, true],
        [300, false],
      ],
    };
    writeRuns([legacy]);

    const best = await localLeaderboard.bestRunWithRecording();
    expect(best).not.toBeNull();
    expect(best?.recording).toEqual([
      [
        [0, false],
        [120, true],
        [300, false],
      ],
    ]);
  });

  it("keeps segmented recordings and discards malformed payloads", async () => {
    const run: RunWithRecording = {
      id: "new",
      name: "ace",
      score: 9,
      level: 2,
      createdAt: 2,
      recording: [
        [
          [0, false],
          [50, true],
        ],
        [[0, true]],
      ],
    };
    writeRuns([
      run,
      { id: "broken", score: 100, recording: "not-a-tape" },
    ]);

    const best = await localLeaderboard.bestRunWithRecording();
    expect(best?.id).toBe("broken");
    // The malformed high-score run normalises to an empty, replayable shape.
    expect(best?.recording).toEqual([]);
  });

  it("picks the highest-scoring run as the ghost", async () => {
    writeRuns([
      { id: "a", score: 3, createdAt: 1, recording: [] },
      { id: "b", score: 12, createdAt: 2, recording: [] },
      { id: "c", score: 7, createdAt: 3, recording: [] },
    ]);
    const best = await localLeaderboard.bestRunWithRecording();
    expect(best?.id).toBe("b");
  });
});

describe("remote leaderboard", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("fetches the plain ghost endpoint by default", async () => {
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(
        new Response(JSON.stringify({ id: "x", recording: [] }), {
          status: 200,
        }),
      );
    const client = createRemoteLeaderboard("https://api.test");

    await client.bestRunWithRecording();
    expect(fetchMock.mock.calls[0][0]).toBe("https://api.test/ghost");
  });

  it("adds a cache-busting query when forceFresh is requested", async () => {
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(
        new Response(
          JSON.stringify({
            id: "x",
            recording: [
              [0, false],
              [10, true],
            ],
          }),
          { status: 200 },
        ),
      );
    const client = createRemoteLeaderboard("https://api.test");

    const run = await client.bestRunWithRecording({ forceFresh: true });
    const url = fetchMock.mock.calls[0][0] as string;
    expect(url).toMatch(/^https:\/\/api\.test\/ghost\?fresh=\d+$/);
    // Legacy flat tapes arriving from the server are normalised on the way in.
    expect(run?.recording).toEqual([
      [
        [0, false],
        [10, true],
      ],
    ]);
  });

  it("treats a 404 as having no best run", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(null, { status: 404 }),
    );
    const client = createRemoteLeaderboard("https://api.test");
    expect(await client.bestRunWithRecording()).toBeNull();
  });
});
