import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import * as fx from '../src/math/fixed.ts';
import { SpatialGrid } from '../src/broadphase.ts';

// Cells are 40 world units wide. Entities are bucketed by their centre;
// the grid covers +/-480 units per axis and clamps anything beyond.
type Entity = { x: number; y: number; active?: boolean };

function gridOf(entities: Entity[], capacity = entities.length): SpatialGrid {
  const grid = new SpatialGrid(capacity);
  build(grid, entities);
  return grid;
}

function build(grid: SpatialGrid, entities: Entity[]): void {
  grid.build(
    entities.length,
    (i) => fx.fromInt((entities[i] as Entity).x),
    (i) => fx.fromInt((entities[i] as Entity).y),
    (i) => (entities[i] as Entity).active !== false,
  );
}

function query(grid: SpatialGrid, minX: number, minY: number, maxX: number, maxY: number): number[] {
  const seen: number[] = [];
  grid.queryBox(fx.fromInt(minX), fx.fromInt(minY), fx.fromInt(maxX), fx.fromInt(maxY), (i) => seen.push(i));
  return seen;
}

type Box = readonly [minX: number, minY: number, maxX: number, maxY: number];
const WHOLE_WORLD: Box = [-480, -480, 479, 479];

describe('SpatialGrid: queryBox', () => {
  it('returns exactly the entities whose cell overlaps the box', () => {
    const grid = gridOf([
      { x: 0, y: 0 }, //  cell x 12 (positions -39..39 share the centre cell)
      { x: 50, y: 0 }, // cell x 13
      { x: 130, y: 0 }, // cell x 15
      { x: 50, y: 200 }, // cell x 13, a different row
    ]);
    assert.deepEqual(query(grid, 41, 0, 60, 0), [1]);
    assert.deepEqual(query(grid, 0, 0, 90, 0), [0, 1]);
    assert.deepEqual(query(grid, 120, -10, 150, 10), [2]);
    assert.deepEqual(query(grid, 200, 200, 300, 300), []);
  });

  it('visits cells row by row and entities in ascending index within a cell', () => {
    // Pinned exactly: the order is a pure function of positions and index,
    // never of insertion history or hashing. It is not globally ascending
    // across cells -- entity 0 sits in a later cell than 1 and 2.
    const grid = gridOf([
      { x: 50, y: 0 },
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 0, y: -45 },
    ]);
    assert.deepEqual(query(grid, 0, -45, 60, 0), [3, 1, 2, 0]);
  });

  it('clamps positions past +/-480 into the border cells and still finds them', () => {
    const grid = gridOf([
      { x: 20000, y: -20000 },
      { x: -20000, y: 20000 },
      { x: 0, y: 0 },
    ]);
    assert.deepEqual(query(grid, 470, -480, 480, -470), [0]);
    assert.deepEqual(query(grid, -480, 470, -470, 480), [1]);
    // A query box far outside the grid is clamped the same way, not an error.
    assert.deepEqual(query(grid, 9000, -9000, 9001, -8999), [0]);
    assert.deepEqual(query(grid, -20000, -20000, 20000, 20000).sort(), [0, 1, 2]);
  });

  it('never returns inactive entities', () => {
    const entities: Entity[] = [{ x: 0, y: 0 }, { x: 0, y: 0, active: false }, { x: 0, y: 0 }];
    const grid = gridOf(entities);
    assert.deepEqual(query(grid, ...WHOLE_WORLD), [0, 2]);
    entities[1] = { x: 0, y: 0 };
    entities[2] = { x: 0, y: 0, active: false };
    build(grid, entities);
    assert.deepEqual(query(grid, ...WHOLE_WORLD), [0, 1]);
  });

  it('visits each entity once even when the box spans many cells', () => {
    const entities: Entity[] = [];
    for (let i = 0; i < 20; i++) entities.push({ x: -400 + i * 40, y: (i % 5) * 40 - 80 });
    const grid = gridOf(entities);
    const seen = query(grid, ...WHOLE_WORLD);
    assert.equal(seen.length, 20);
    assert.equal(new Set(seen).size, 20);
    // The next query must still see them: the visited marks belong to one query.
    assert.deepEqual(query(grid, ...WHOLE_WORLD), seen);
  });
});

describe('SpatialGrid: build', () => {
  const entities: Entity[] = [
    { x: 0, y: 0 },
    { x: 50, y: 0 },
    { x: -130, y: 90 },
    { x: 300, y: -200, active: false },
    { x: 10, y: 5 },
  ];
  const boxes: Box[] = [WHOLE_WORLD, [0, 0, 90, 0], [-200, 0, 0, 100], [250, -250, 350, -150]];
  const answers = (grid: SpatialGrid) => boxes.map((box) => query(grid, ...box));

  it('gives identical query results for two builds of the same input', () => {
    const grid = gridOf(entities);
    const first = answers(grid);
    build(grid, entities);
    assert.deepEqual(answers(grid), first);
    assert.deepEqual(answers(gridOf(entities)), first);
  });

  it('a rebuild leaves nothing behind from the previous tick', () => {
    const grid = gridOf(entities);
    build(grid, [{ x: 400, y: 400 }, { x: 400, y: 400 }, { x: 400, y: 400 }, { x: 400, y: 400 }, { x: 400, y: 400 }]);
    build(grid, entities);
    assert.deepEqual(answers(grid), answers(gridOf(entities)));
  });

  it('only the first `count` entities take part', () => {
    const grid = gridOf(entities, 8);
    build(grid, entities.slice(0, 2));
    assert.deepEqual(query(grid, ...WHOLE_WORLD), [0, 1]);
  });
});
