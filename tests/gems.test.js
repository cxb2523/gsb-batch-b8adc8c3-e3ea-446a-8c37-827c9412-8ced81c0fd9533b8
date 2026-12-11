import { describe, expect, it } from 'vitest';
import { FLASH_SEC, ROW_MOST, createGems } from '../src/looks/lib/gems.js';

const BAR = 5;
const LONG = 80;
const DT = 1 / 60;

// A run of numbers from 0 to 1 that is the same every time.
function seeded(seed = 7) {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) % 4294967296;
    return s / 4294967296;
  };
}
const make = () => createGems({ random: seeded(), lanes: 5, bar: BAR });
// How far a place is from the middle of a slot, in world units.
const offSlot = (z, total) => {
  const m = (((z - total - BAR / 2) % BAR) + BAR) % BAR;
  return Math.min(m, BAR - m);
};
// The row of slots a gem is in, as a whole number that stays with it.
const rowOf = (z, total) => Math.round((z - total - BAR / 2) / BAR);

describe('the gems', () => {
  it('opens with gems along the whole board, about as many as asked', () => {
    const gems = make();
    gems.step({ total: 0, long: LONG, count: 10, dt: DT });
    expect(gems.list.length).toBeGreaterThanOrEqual(5);
    expect(gems.list.length).toBeLessThanOrEqual(10);
    const zs = gems.list.map((gem) => gem.z);
    expect(Math.max(...zs) - Math.min(...zs)).toBeGreaterThan(LONG / 2);
    for (const z of zs) {
      expect(z).toBeLessThan(0);
      expect(z).toBeGreaterThanOrEqual(-LONG - BAR);
    }
  });

  it('never has more than the count', () => {
    const gems = make();
    let total = 0;
    let seen = 0;
    for (let i = 0; i < 2000; i++) {
      total += 0.3;
      gems.step({ total, long: LONG, count: 10, dt: DT });
      expect(gems.list.length).toBeLessThanOrEqual(10);
      seen += gems.list.length;
    }
    // And about as many as asked, on the whole.
    expect(seen / 2000).toBeGreaterThan(6);
  });

  it('keeps every gem half way between two bars', () => {
    const gems = make();
    let total = 0;
    for (let i = 0; i < 4000; i++) {
      total += i % 7 === 0 ? 61.37 : 0.21;
      gems.step({ total, long: LONG, count: 12, dt: DT });
      for (const gem of gems.list) expect(offSlot(gem.z, total)).toBeLessThan(1e-6);
    }
    expect(total).toBeGreaterThan(BAR * 4096);
  });

  it('moves gems only as far as the board has scrolled', () => {
    const gems = make();
    gems.step({ total: 0, long: LONG, count: 10, dt: DT });
    const before = new Map(gems.list.map((gem) => [gem.id, gem.z]));
    gems.step({ total: 0.4, long: LONG, count: 10, dt: DT });
    for (const gem of gems.list) if (before.has(gem.id)) expect(gem.z).toBeCloseTo(before.get(gem.id) + 0.4, 9);
  });

  it('never puts two gems in one lane of one row, nor more than 2 in a row', () => {
    const gems = make();
    let total = 0;
    for (let i = 0; i < 3000; i++) {
      total += 0.25;
      gems.step({ total, long: LONG, count: 24, dt: DT });
      const rows = new Map();
      for (const gem of gems.list) {
        const row = rowOf(gem.z, total);
        const lanes = rows.get(row) ?? [];
        expect(lanes).not.toContain(gem.lane);
        lanes.push(gem.lane);
        rows.set(row, lanes);
        expect(lanes.length).toBeLessThanOrEqual(ROW_MOST);
        expect(gem.lane).toBeGreaterThanOrEqual(0);
        expect(gem.lane).toBeLessThan(5);
      }
    }
  });

  it('takes a gem off at the strike line and flashes its lane', () => {
    const gems = make();
    let total = 0;
    gems.step({ total, long: LONG, count: 10, dt: DT });
    let flashed = -1;
    for (let i = 0; i < 2000 && flashed < 0; i++) {
      const nearest = [...gems.list].sort((a, b) => b.z - a.z)[0];
      total += 0.05;
      gems.step({ total, long: LONG, count: 10, dt: DT });
      if (nearest && !gems.list.some((gem) => gem.id === nearest.id)) {
        flashed = nearest.lane;
        expect(gems.flashes[flashed]).toBe(1);
      }
      for (const gem of gems.list) expect(gem.z).toBeLessThan(0);
    }
    expect(flashed).toBeGreaterThanOrEqual(0);
    // With the board held still, the flash dies away.
    for (let t = 0; t < FLASH_SEC + 0.02; t += DT) gems.step({ total, long: LONG, count: 10, dt: DT });
    expect(gems.flashes[flashed]).toBe(0);
  });

  it('is busy while a gem is on the board or a target is still flashing', () => {
    const gems = make();
    let total = 0;
    gems.step({ total, long: LONG, count: 3, dt: DT });
    expect(gems.busy()).toBe(true);
    while (gems.list.length > 0) {
      total += 0.5;
      gems.step({ total, long: LONG, count: 0, dt: DT });
    }
    // The last gem has just gone, and its target is lit.
    expect(gems.busy()).toBe(true);
    for (let t = 0; t < FLASH_SEC + 0.02; t += DT) gems.step({ total, long: LONG, count: 0, dt: DT });
    expect(gems.busy()).toBe(false);
    expect([...gems.flashes]).toEqual([0, 0, 0, 0, 0]);
  });

  it('no travel, no change', () => {
    const gems = make();
    gems.step({ total: 12, long: LONG, count: 10, dt: DT });
    const before = gems.list.map((gem) => [gem.id, gem.lane, gem.z]);
    for (let i = 0; i < 600; i++) gems.step({ total: 12, long: LONG, count: 10, dt: DT });
    expect(gems.list.map((gem) => [gem.id, gem.lane, gem.z])).toEqual(before);
  });

  it('a lower count lets gems ride out, a count of 0 empties the board in time', () => {
    const gems = make();
    let total = 0;
    gems.step({ total, long: LONG, count: 12, dt: DT });
    const known = new Set(gems.list.map((gem) => gem.id));
    const places = new Map(gems.list.map((gem) => [gem.id, gem.z]));
    for (let i = 0; i < 1000; i++) {
      total += 0.1;
      gems.step({ total, long: LONG, count: 0, dt: DT });
      for (const gem of gems.list) {
        expect(known.has(gem.id)).toBe(true);
        expect(gem.z).toBeCloseTo(places.get(gem.id) + total, 6);
      }
    }
    expect(gems.list.length).toBe(0);
  });

  it('a count raised again adds gems only at the far end', () => {
    const gems = make();
    let total = 0;
    gems.step({ total, long: LONG, count: 12, dt: DT });
    for (let i = 0; i < 1000; i++) {
      total += 0.1;
      gems.step({ total, long: LONG, count: 0, dt: DT });
    }
    const known = new Set();
    for (let i = 0; i < 600; i++) {
      total += 0.1;
      gems.step({ total, long: LONG, count: 12, dt: DT });
      for (const gem of gems.list) {
        if (!known.has(gem.id)) expect(gem.z).toBeLessThan(-LONG + BAR);
        known.add(gem.id);
      }
    }
    expect(known.size).toBeGreaterThan(3);
  });

  it('a jump in total starts afresh without piling up', () => {
    const gems = make();
    gems.step({ total: 0, long: LONG, count: 10, dt: DT });
    gems.step({ total: 10000, long: LONG, count: 10, dt: DT });
    expect(gems.list.length).toBeLessThanOrEqual(10);
    expect(gems.list.length).toBeGreaterThan(0);
    for (const gem of gems.list) {
      expect(gem.z).toBeLessThan(0);
      expect(gem.z).toBeGreaterThanOrEqual(-LONG - BAR);
      expect(offSlot(gem.z, 10000)).toBeLessThan(1e-6);
    }
    gems.step({ total: 9000, long: LONG, count: 10, dt: DT });
    for (const gem of gems.list) expect(gem.z).toBeLessThan(0);
  });
});
