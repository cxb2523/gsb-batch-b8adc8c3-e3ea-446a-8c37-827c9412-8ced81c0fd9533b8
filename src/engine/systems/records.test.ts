import { describe, expect, it } from 'vitest';
import { applyRun, parseRecordBook, recordKey } from './records';

const key = recordKey('berth4', 'calm');

describe('records', () => {
  it('counts the first clear as a record in both', () => {
    const { outcome } = applyRun({}, key, { time: 300, tier: 3, score: 1000 });
    expect(outcome).toMatchObject({ prev: null, newTime: true, newTier: true });
    expect(outcome.entry).toEqual({ bestTime: 300, bestTier: 3, bestScore: 1000, runs: 1 });
  });

  it('keeps the best of each separately', () => {
    let { book } = applyRun({}, key, { time: 300, tier: 3, score: 1000 });
    const slower = applyRun(book, key, { time: 320, tier: 4, score: 1000 });
    expect(slower.outcome).toMatchObject({ newTime: false, newTier: true });
    expect(slower.outcome.entry).toEqual({ bestTime: 300, bestTier: 4, bestScore: 1000, runs: 2 });
    book = slower.book;
    const faster = applyRun(book, key, { time: 250, tier: 2, score: 1000 });
    expect(faster.outcome).toMatchObject({ newTime: true, newTier: false });
    expect(faster.outcome.entry).toEqual({ bestTime: 250, bestTier: 4, bestScore: 1000, runs: 3 });
  });

  it('keeps maps and pressures apart', () => {
    const { book } = applyRun({}, key, { time: 300, tier: 3, score: 1000 });
    expect(
      applyRun(book, recordKey('berth4', 'hot'), { time: 400, tier: 1, score: 1000 }).outcome.prev,
    ).toBe(null);
  });

  it('drops malformed stored entries', () => {
    const raw = JSON.stringify({
      a: { bestTime: 200, bestTier: 2, runs: 1 },
      b: { bestTime: 'x' },
      c: null,
      d: { bestTime: 200, bestTier: 99, runs: 1 },
      e: { bestTime: 200, bestTier: 2, runs: -1 },
    });
    expect(parseRecordBook(raw)).toEqual({
      a: { bestTime: 200, bestTier: 2, bestScore: 0, runs: 1 },
    });
    expect(parseRecordBook('{oops')).toEqual({});
    expect(parseRecordBook('[]')).toEqual({});
  });
});

describe('best score', () => {
  it('keeps the highest score on its own', () => {
    const first = applyRun({}, key, { time: 300, tier: 3, score: 1500 });
    const lower = applyRun(first.book, key, { time: 200, tier: 4, score: 1200 });
    expect(lower.outcome).toMatchObject({ newTime: true, newTier: true, newScore: false });
    expect(lower.outcome.entry.bestScore).toBe(1500);
    expect(applyRun(lower.book, key, { time: 400, tier: 1, score: 2100 }).outcome.newScore).toBe(
      true,
    );
  });
});
