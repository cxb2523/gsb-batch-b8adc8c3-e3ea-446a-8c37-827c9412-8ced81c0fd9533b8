import { expect, test } from 'vitest';
import { BROW_NEAR, LEAST, landBrows, landGeometry, rolling, rounded } from '../src/looks/lib/land-kit.js';
import { SUN, SUN_RISE, SUN_SIDE } from '../src/looks/lib/dust.js';
import { duneAt } from '../src/looks/scene/dunes.js';
import { hellAt } from '../src/looks/scene/hellscape.js';
import { landAt } from '../src/looks/scene/hills.js';
import { moonAt } from '../src/looks/scene/moon.js';
import { trackAt } from '../src/looks/scene/motocross.js';
import { snowAt } from '../src/looks/scene/northpole.js';
import { duneAt as plainDuneAt } from './reference/dunes.js';
import { hellAt as plainHellAt } from './reference/hellscape.js';
import { landAt as plainLandAt } from './reference/hills.js';
import { moonAt as plainMoonAt } from './reference/moon.js';
import { trackAt as plainTrackAt } from './reference/motocross.js';
import { snowAt as plainSnowAt } from './reference/northpole.js';

// How far a scene's height may be from the plain arithmetic's, in world units.
const CLOSE = 1e-6;
// How far out the land's mesh reaches, in world units, and a little more.
const OUT = 5600;

// Numbers from 0 to 1, the same every run.
const seeded = (seed) => () => {
  seed = (seed * 1664525 + 1013904223) >>> 0;
  return seed / 2 ** 32;
};

// Places all over a land: a grid over the whole of it, and scattered ones, most of them
// near the ridge, where the land is seen from close to.
function places() {
  const random = seeded(7);
  const at = [];
  for (let x = -OUT; x <= OUT; x += 140) for (let z = -OUT; z <= OUT; z += 140) at.push([x, z]);
  for (let i = 0; i < 60000; i++) {
    const far = i % 3 ? 900 : OUT;
    at.push([(random() * 2 - 1) * far, -70 + (random() * 2 - 1) * far]);
  }
  return at;
}

const LANDS = [
  ['moon', moonAt, plainMoonAt],
  ['hills', landAt, plainLandAt],
  ['dunes', duneAt, plainDuneAt],
  ['motocross', trackAt, plainTrackAt],
  ['northpole', snowAt, plainSnowAt],
  ['hellscape', hellAt, plainHellAt],
];

test.each(LANDS)('the %s land stands as high as its plain arithmetic says, everywhere', (name, heightAt, plainAt) => {
  let worst = 0;
  let raised = 0;
  for (const [x, z] of places()) {
    const high = plainAt(x, z);
    if (high !== 0) raised++;
    worst = Math.max(worst, Math.abs(heightAt(x, z) - high));
  }
  expect(worst).toBeLessThan(CLOSE);
  // The places are not all on the level ground.
  expect(raised).toBeGreaterThan(40000);
});

test('rounded hills are the plain sum of their bells, less only what is too small to count', () => {
  const hills = [
    { at: [-210, -330], size: [170, 80], turn: 0.25, high: 30 },
    { at: [480, -700], size: [260, 140], turn: -0.4, high: 62 },
    { at: [20, 360], size: [260, 110], turn: 0, high: 40 },
  ];
  const plain = (x, z) => {
    let high = 0;
    for (const hill of hills) {
      const dx = x - hill.at[0];
      const dz = z - hill.at[1];
      const along = (dx * Math.cos(hill.turn) + dz * Math.sin(hill.turn)) / hill.size[0];
      const across = (dz * Math.cos(hill.turn) - dx * Math.sin(hill.turn)) / hill.size[1];
      high += hill.high * Math.exp(-(along * along + across * across));
    }
    return high;
  };
  const at = rounded(hills);
  const random = seeded(3);
  for (let i = 0; i < 20000; i++) {
    const x = (random() * 2 - 1) * 3000;
    const z = (random() * 2 - 1) * 3000;
    expect(Math.abs(at(x, z) - plain(x, z))).toBeLessThanOrEqual(hills.length * LEAST + 1e-12);
  }
  expect(at(-210, -330)).toBeGreaterThan(30);
  // Far from every hill there is nothing at all.
  expect(at(4000, 4000)).toBe(0);
});

test('rolling waves are the plain sum of their sines', () => {
  const waves = [[410, 130, 0.4], [-170, 520, 2.1], [260, -330, 4.4]];
  const at = rolling(waves);
  const random = seeded(5);
  for (let i = 0; i < 20000; i++) {
    const x = (random() * 2 - 1) * OUT;
    const z = (random() * 2 - 1) * OUT;
    let sum = 0;
    for (const [wx, wz, phase] of waves) sum += Math.sin(((x * wx + z * wz) / (wx * wx + wz * wz)) * 2 * Math.PI + phase);
    expect(at(x, z)).toBeCloseTo(sum, 9);
  }
});

test('the land\'s mesh has a point for every height, a normal of length 1, and a brow only under a hard light', () => {
  const soft = landGeometry(landAt);
  const position = soft.getAttribute('position');
  const normal = soft.getAttribute('normal');
  expect(soft.getAttribute('brow')).toBeUndefined();
  for (let v = 0; v < position.count; v += 37) {
    expect(position.getY(v)).toBeCloseTo(landAt(position.getX(v), position.getZ(v)), 3);
    expect(Math.hypot(normal.getX(v), normal.getY(v), normal.getZ(v))).toBeCloseTo(1, 5);
    expect(normal.getY(v)).toBeGreaterThan(0);
  }
  const hard = landGeometry(moonAt, { sun: SUN, side: SUN_SIDE });
  expect(hard.getAttribute('brow').count).toBe(hard.getAttribute('position').count);
});

test('the moon\'s quick search for brows loses no shadow that the whole search finds', () => {
  const hard = { sun: SUN, side: SUN_SIDE };
  const geometry = landGeometry(moonAt, hard);
  const position = geometry.getAttribute('position').array;
  const brow = geometry.getAttribute('brow').array;
  // The whole search at every point.
  const whole = landBrows(moonAt, position, hard, 1);
  const near = BROW_NEAR * SUN_RISE;
  // Every point of a triangle that holds a point whose brow is the quick search's must be
  // well clear of the light's steepness, by the whole search too: only then is the
  // triangle drawn the same, lit all over.
  const index = geometry.getIndex().array;
  let quick = 0;
  let shadowed = 0;
  for (let i = 0; i < index.length; i += 3) {
    const corners = [index[i], index[i + 1], index[i + 2]];
    if (corners.some((v) => whole[v] >= SUN_RISE)) shadowed++;
    if (corners.every((v) => brow[v] === whole[v])) continue;
    quick++;
    for (const v of corners) {
      expect(whole[v]).toBeLessThan(near);
      expect(brow[v]).toBeLessThanOrEqual(whole[v]);
    }
  }
  // Most of the moon is lit and takes the quick search, and some of it is in shadow.
  expect(quick).toBeGreaterThan(index.length / 6);
  expect(shadowed).toBeGreaterThan(100);
});
