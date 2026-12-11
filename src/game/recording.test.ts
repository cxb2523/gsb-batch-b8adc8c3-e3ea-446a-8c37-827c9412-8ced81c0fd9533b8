import { describe, expect, it } from "vitest";
import {
  appendEvent,
  compactSegment,
  normalizeRecording,
  recordingDurationMs,
  segmentForFlight,
  valueAt,
  type Recording,
  type RecordingSegment,
} from "./recording";

describe("recording", () => {
  it("appends edges only when the value actually changes", () => {
    let r: RecordingSegment = [];
    r = appendEvent(r, 0, false);
    r = appendEvent(r, 100, false);
    r = appendEvent(r, 200, true);
    r = appendEvent(r, 300, true);
    r = appendEvent(r, 400, false);
    expect(r).toEqual([
      [0, false],
      [200, true],
      [400, false],
    ]);
  });

  it("rounds and clamps timestamps", () => {
    let r: RecordingSegment = [];
    r = appendEvent(r, -5, false);
    r = appendEvent(r, 12.7, true);
    expect(r).toEqual([
      [0, false],
      [13, true],
    ]);
  });

  it("ignores non-finite timestamps instead of corrupting the tape", () => {
    let r: RecordingSegment = [[0, false]];
    r = appendEvent(r, Number.NaN, true);
    r = appendEvent(r, Number.POSITIVE_INFINITY, true);
    expect(r).toEqual([[0, false]]);
  });

  it("resolves the right value at a given time", () => {
    const r: RecordingSegment = [
      [0, false],
      [100, true],
      [250, false],
      [400, true],
    ];
    expect(valueAt(r, 0)).toBe(false);
    expect(valueAt(r, 50)).toBe(false);
    expect(valueAt(r, 100)).toBe(true);
    expect(valueAt(r, 200)).toBe(true);
    expect(valueAt(r, 250)).toBe(false);
    expect(valueAt(r, 999)).toBe(true);
  });

  it("returns false on an empty recording or an out-of-range lookup", () => {
    expect(valueAt([], 0)).toBe(false);
    expect(valueAt([], 9999)).toBe(false);
    expect(valueAt([[10, true]], -1)).toBe(false);
    expect(valueAt([[10, true]], Number.NaN)).toBe(false);
    expect(recordingDurationMs([])).toBe(0);
  });

  it("reports the duration as the last event's timestamp", () => {
    expect(
      recordingDurationMs([
        [0, false],
        [500, true],
        [1234, false],
      ]),
    ).toBe(1234);
  });

  describe("compactSegment", () => {
    it("leaves short segments untouched", () => {
      const r: RecordingSegment = [
        [0, false],
        [100, true],
      ];
      expect(compactSegment(r)).toBe(r);
    });

    it("keeps a long flight bounded instead of dropping later input", () => {
      // Realistic edges: a thrust every ~250 ms across a very long flight.
      const segment: RecordingSegment = [];
      for (let i = 0; i < 6000; i++) {
        segment.push([i * 250, i % 2 === 0]);
      }
      const compacted = compactSegment(segment);
      expect(compacted.length).toBeLessThanOrEqual(5000);
      // Timestamps stay ordered and non-negative.
      expect(compacted[0][0]).toBe(0);
      for (let i = 1; i < compacted.length; i++) {
        expect(compacted[i][0]).toBeGreaterThanOrEqual(compacted[i - 1][0]);
        expect(compacted[i][0]).toBeGreaterThanOrEqual(0);
      }
      // The true end time and end state are preserved so the replay stops at
      // the right moment instead of freezing early.
      expect(compacted[compacted.length - 1]).toEqual(
        segment[segment.length - 1],
      );
      // Edges sampled well above the quantisation grid still reconstruct the
      // same up/down value at those moments (only sub-grid flutter is lost).
      const sampleAt = 1000 * 250;
      expect(valueAt(compacted, sampleAt)).toBe(valueAt(segment, sampleAt));
    });

    it("always terminates and stays bounded even for pathological input", () => {
      const segment: RecordingSegment = [];
      for (let i = 0; i < 20000; i++) {
        segment.push([i, i % 2 === 0]);
      }
      const compacted = compactSegment(segment);
      expect(compacted.length).toBeGreaterThan(0);
      expect(compacted.length).toBeLessThanOrEqual(5000);
      expect(compacted[compacted.length - 1]).toEqual(
        segment[segment.length - 1],
      );
    });

    it("never keeps two consecutive edges with the same up value", () => {
      const segment: RecordingSegment = [];
      for (let i = 0; i < 6000; i++) {
        segment.push([i, i % 2 === 0]);
      }
      const compacted = compactSegment(segment);
      for (let i = 1; i < compacted.length; i++) {
        expect(compacted[i][1]).not.toBe(compacted[i - 1][1]);
      }
    });

    it("auto-compacts through appendEvent once the soft limit is passed", () => {
      let segment: RecordingSegment = [];
      for (let i = 0; i < 4200; i++) {
        segment = appendEvent(segment, i, i % 2 === 0);
      }
      expect(segment.length).toBeLessThanOrEqual(5000);
    });
  });

  describe("normalizeRecording", () => {
    it("passes through an already segmented recording", () => {
      const recording: Recording = [
        [
          [0, false],
          [10, true],
        ],
        [[5, false]],
      ];
      expect(normalizeRecording(recording)).toEqual(recording);
    });

    it("wraps a legacy flat tape as the first flight's segment", () => {
      const legacy = [
        [0, false],
        [100, true],
        [200, false],
      ];
      expect(normalizeRecording(legacy)).toEqual([legacy]);
    });

    it("drops malformed events and empty segments without throwing", () => {
      expect(normalizeRecording(null)).toEqual([]);
      expect(normalizeRecording(undefined)).toEqual([]);
      expect(normalizeRecording("nope")).toEqual([]);
      expect(normalizeRecording([])).toEqual([]);
      expect(
        normalizeRecording([
          [
            [0, false],
            [50, "up"],
            [NaN, true],
          ],
          [],
          [[80, true]],
        ]),
      ).toEqual([
        [[0, false]],
        [[80, true]],
      ]);
    });
  });

  describe("segmentForFlight", () => {
    const recording: Recording = [
      [[0, false]],
      [[0, true]],
      [[0, false]],
    ];

    it("returns the segment recorded for a given flight", () => {
      expect(segmentForFlight(recording, 0)).toEqual([[0, false]]);
      expect(segmentForFlight(recording, 2)).toEqual([[0, false]]);
    });

    it("parks on the last available segment rather than reading another flight", () => {
      expect(segmentForFlight(recording, 9)).toEqual([[0, false]]);
    });

    it("returns null when there is no best run or nothing recorded", () => {
      expect(segmentForFlight([], 0)).toBeNull();
      expect(segmentForFlight([[]], 0)).toBeNull();
    });
  });
});
