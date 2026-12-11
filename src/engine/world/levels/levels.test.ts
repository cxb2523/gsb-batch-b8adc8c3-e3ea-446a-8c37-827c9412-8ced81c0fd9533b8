import { describe, expect, it } from 'vitest';

import {
  BERTH4_LEVEL,
  DEFAULT_LEVEL_ID,
  getLevelDef,
  listLevelIds,
  mergeMissionFlow,
  resolveLevelDef,
  resolveLevelId,
} from './index';
import { BERTH4_LEVEL as Berth4Direct } from './berth4';
import { SHED } from '../berth4-shed-kit';
import { BERTH4_YARD_COVER, SHED_RECT, YARD, YARD_PUDDLES, onStack } from './berth4-yard';

describe('level registry', () => {
  it('starts on the railyard and lists the maps in story order', () => {
    expect(DEFAULT_LEVEL_ID).toBe('railyard');
    expect(listLevelIds()).toEqual(['railyard', 'office', 'berth4']);
    expect(getLevelDef().id).toBe('railyard');
    expect(getLevelDef('missing').id).toBe('railyard');
    expect(getLevelDef('berth4')).toBe(BERTH4_LEVEL);
    expect(Berth4Direct.id).toBe('berth4');
  });

  it('resolves ?level= from params', () => {
    expect(resolveLevelId({ level: 'berth4' })).toBe('berth4');
    expect(resolveLevelId({ level: 'nope' })).toBe('railyard');
    expect(resolveLevelDef(undefined).id).toBe('railyard');
  });
});

describe('berth4 mission layer', () => {
  it('has two power feeds, the mast finale, extraction and spawn pools', () => {
    expect(BERTH4_LEVEL.relays.map((r) => r.id)).toEqual(['feed_a', 'feed_b']);
    expect(BERTH4_LEVEL.relays.every((r) => r.prop === 'power_feed')).toBe(true);
    expect(BERTH4_LEVEL.mast?.coreHp).toBeGreaterThan(0);
    expect(BERTH4_LEVEL.mast?.escapeSeconds).toBeGreaterThan(0);
    expect(BERTH4_LEVEL.extraction.pos).toEqual([29, 0, 20]);
    expect(BERTH4_LEVEL.extraction.radius).toBe(2.5);
    expect(BERTH4_LEVEL.playerStart.pos[0]).toBe(-32);
    const ground = BERTH4_LEVEL.enemySpawns.filter((s) => s.type === 'ground');
    const air = BERTH4_LEVEL.enemySpawns.filter((s) => s.type === 'air');
    expect(ground.length).toBeGreaterThan(10);
    expect(air.length).toBeGreaterThan(5);
    expect(BERTH4_LEVEL.cinematicPath.length).toBeGreaterThanOrEqual(2);
    expect(BERTH4_LEVEL.zones.map((z) => z.name)).toEqual([
      'gate',
      'yard',
      'shed',
      'quay',
      'stacks',
      'road',
      'works',
    ]);
  });

  it('places the relays and every spawn inside their zones and the terrain', () => {
    const zone = (name: string) => BERTH4_LEVEL.zones.find((z) => z.name === name);
    const inside = (
      pos: readonly number[],
      min: readonly number[],
      max: readonly number[],
    ): boolean =>
      pos[0]! >= min[0]! && pos[0]! <= max[0]! && pos[2]! >= min[1]! && pos[2]! <= max[1]!;
    const { terrain } = BERTH4_LEVEL;
    for (const item of [...BERTH4_LEVEL.relays, ...BERTH4_LEVEL.enemySpawns]) {
      const z = zone(item.zone);
      expect(z, item.zone).toBeDefined();
      expect(inside(item.pos, z!.min, z!.max), `${item.zone} ${item.pos.join(',')}`).toBe(true);
    }
    for (const relay of BERTH4_LEVEL.relays) {
      expect(inside(relay.pos, terrain.min, terrain.max)).toBe(true);
    }
    expect(BERTH4_LEVEL.relays.find((r) => r.id === 'feed_b')?.zone).toBe('stacks');
    // The mast is in the northern operating area, far enough away from the evacuation point (it takes a while to evacuate)
    const mast = BERTH4_LEVEL.mast!,
      works = zone('works')!;
    expect(inside([mast.at[0], 0, mast.at[1]], works.min, works.max)).toBe(true);
    const [ex, , ez] = BERTH4_LEVEL.extraction.pos;
    expect(Math.hypot(mast.at[0] - ex, mast.at[1] - ez)).toBeGreaterThan(60);
  });

  it('keeps the yard spawns, cover and puddles out of the container stacks', () => {
    const inYard = (x: number, z: number) =>
      x > YARD.west && x < YARD.east && z > YARD.south && z < YARD.north;
    for (const s of BERTH4_LEVEL.enemySpawns) {
      if (s.type === 'ground' && inYard(s.pos[0], s.pos[2])) {
        expect(onStack(s.pos[0], s.pos[2], 0.5), s.pos.join(',')).toBe(false);
      }
    }
    for (const [x, y, z] of BERTH4_YARD_COVER) {
      if (y < 0.5) expect(onStack(x, z, 0.3), `${x},${z}`).toBe(false);
    }
    // Puddles within 1.2 times the radius (and more than 10% deep) will not be placed under the box
    const ring = [
      [0, 0],
      [1.2, 0],
      [-1.2, 0],
      [0, 1.2],
      [0, -1.2],
      [0.85, 0.85],
      [-0.85, 0.85],
      [0.85, -0.85],
      [-0.85, -0.85],
    ] as const;
    for (const [x, z, rx, rz] of YARD_PUDDLES) {
      for (const [u, v] of ring) {
        expect(onStack(x + u * rx, z + v * rz), `${x},${z}`).toBe(false);
      }
    }
    // The commanding point is on the top of C1 box, the foot of the stairs is on the ground, south of the stairs
    const [rx, ry, rz] = BERTH4_LEVEL.vantage.roof;
    expect(ry).toBeGreaterThan(2.5);
    expect(onStack(rx, rz)).toBe(true);
    expect(BERTH4_LEVEL.vantage.stairsFoot[1]).toBe(0);
    expect(
      onStack(BERTH4_LEVEL.vantage.stairsFoot[0], BERTH4_LEVEL.vantage.stairsFoot[2], 0.5),
    ).toBe(false);
  });

  it('copies the shed walls that the yard keeps clear of', () => {
    expect(SHED_RECT).toEqual({ x0: SHED.x0, x1: SHED.x1, z0: SHED.z0, z1: SHED.z1 });
  });

  it('authors boarding hold timing for game flow merge', () => {
    expect(BERTH4_LEVEL.mission?.boardSeconds).toBe(4.2);
    const merged = mergeMissionFlow(
      { boardSeconds: 9, spawnFar: 1, cutSeconds: 1 },
      BERTH4_LEVEL.mission,
    );
    expect(merged.boardSeconds).toBe(4.2);
    expect(merged.spawnFar).toBe(18);
  });
});

describe('daily rotation', () => {
  it('only names maps that exist', async () => {
    const { DAILY_LEVELS } = await import('../../systems/daily');
    const { LEVEL_DEFS } = await import('./index');
    for (const id of DAILY_LEVELS) expect(Object.hasOwn(LEVEL_DEFS, id)).toBe(true);
  });
});

describe('railyard mission layer', () => {
  const level = resolveLevelDef({ level: 'railyard' });
  const inside = (
    pos: readonly number[],
    min: readonly number[],
    max: readonly number[],
  ): boolean =>
    pos[0]! >= min[0]! && pos[0]! <= max[0]! && pos[2]! >= min[1]! && pos[2]! <= max[1]!;

  it('is a riverbank level with one keycard, a gate hold and an exit at the gate', () => {
    expect(level.id).toBe('railyard');
    expect(level.base).toBe('riverbank');
    expect(level.relays.map((r) => r.prop)).toEqual(['keycard_case']);
    expect(level.hold?.seconds).toBeGreaterThan(0);
    const hold = level.hold!;
    // The evacuation point is right at the gate, not far from the guard point of the control cabinet.
    expect(
      Math.hypot(
        level.extraction.pos[0] - hold.gate.at[0],
        level.extraction.pos[2] - hold.gate.at[1],
      ),
    ).toBeLessThan(2);
  });

  it('keeps the start, keycard, hold, exit and spawns on the land inside the terrain', () => {
    const { min, max, quayX } = level.terrain;
    const points = [
      level.playerStart.pos,
      ...level.relays.map((r) => r.pos),
      level.hold!.pos,
      level.extraction.pos,
      ...level.enemySpawns.map((s) => s.pos),
      ...level.coverPoints,
    ];
    for (const pos of points) {
      expect(inside(pos, min, max), `${pos} inside terrain`).toBe(true);
      expect(pos[0]!, `${pos} on land`).toBeLessThan(quayX);
    }
  });

  it('starts the player at least 25 m from every enemy spawn', () => {
    const [sx, , sz] = level.playerStart.pos;
    for (const spawn of level.enemySpawns) {
      expect(Math.hypot(spawn.pos[0] - sx, spawn.pos[2] - sz)).toBeGreaterThan(25);
    }
  });
});
