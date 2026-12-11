// Content schema validator tests (Engine Architecture part 2 section 7).
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  validateCharacter,
  assertValidCharacter,
  validateItemSet,
  assertValidItemSet,
  validateHazardConfig,
  assertValidHazardConfig,
  validateArena,
  assertValidArena,
} from '../src/validate.ts';
import { PLACEHOLDER_CHARACTER } from '../src/characters/placeholder/data.ts';
import { BASH_FIGHTER_ITEM_SET } from '../src/items/data.ts';
import { BASH_FIGHTER_HAZARD } from '../src/hazards/data.ts';
import { BATTLE_ROYALE_20_ARENA } from '../src/arenas/battle-royale-20/data.ts';
import type { CharacterData } from '../../sim/src/moves/types.ts';
import type { ArenaData, Platform, SpawnPoint } from '../../sim/src/arena/types.ts';
import { fromInt, fromFloat } from '../../sim/src/math/fixed.ts';

function clone(): CharacterData {
  return JSON.parse(JSON.stringify(PLACEHOLDER_CHARACTER));
}

describe('validateCharacter: the shipped placeholder character', () => {
  it('has no validation errors', () => {
    assert.deepEqual(validateCharacter(PLACEHOLDER_CHARACTER), []);
  });

  it('assertValidCharacter does not throw', () => {
    assert.doesNotThrow(() => assertValidCharacter(PLACEHOLDER_CHARACTER));
  });
});

describe('validateCharacter: error cases', () => {
  it('rejects a non-positive weight', () => {
    const bad = clone();
    bad.weight = 0;
    const errors = validateCharacter(bad);
    assert.ok(errors.some((e) => e.path === 'weight'));
  });

  it('rejects an empty character name', () => {
    const bad = clone();
    bad.name = '   ';
    const errors = validateCharacter(bad);
    assert.ok(errors.some((e) => e.path === 'name'));
  });

  it('rejects a character with no moves', () => {
    const bad = clone();
    bad.moves = [];
    const errors = validateCharacter(bad);
    assert.ok(errors.some((e) => e.path === 'moves'));
  });

  it('rejects duplicate move ids', () => {
    const bad = clone();
    bad.moves[1]!.id = bad.moves[0]!.id;
    const errors = validateCharacter(bad);
    assert.ok(errors.some((e) => e.message.includes('duplicate move id')));
  });

  it('rejects a move with zero frame windows', () => {
    const bad = clone();
    bad.moves[0]!.windows = [];
    const errors = validateCharacter(bad);
    assert.ok(errors.some((e) => e.message.includes('at least one frame window')));
  });

  it('rejects a non-active window that has hitboxes (orphaned hitboxes)', () => {
    const bad = clone();
    (bad.moves[0]!.windows[0] as unknown as { hitboxes: unknown[] }).hitboxes = [
      {
        id: 99,
        offsetX: fromInt(0),
        offsetY: fromInt(0),
        width: fromInt(1),
        height: fromInt(1),
        angleIdx: 0,
        damage: fromInt(1),
        baseKnockback: fromInt(1),
        knockbackGrowth: fromInt(0),
        priority: 1,
      },
    ];
    const errors = validateCharacter(bad);
    assert.ok(errors.some((e) => e.message.includes('orphaned hitboxes')));
  });

  it('rejects a window with a non-positive duration', () => {
    const bad = clone();
    bad.moves[0]!.windows[0]!.duration = 0;
    const errors = validateCharacter(bad);
    assert.ok(errors.some((e) => e.message.includes('duration must be a positive integer')));
  });

  it('rejects duplicate hitbox ids within the same move', () => {
    const bad = clone();
    const activeWindow = bad.moves[0]!.windows.find((w: { kind: string }) => w.kind === 'active') as unknown as
      | { hitboxes: Record<string, unknown>[] }
      | undefined;
    activeWindow!.hitboxes.push({ ...activeWindow!.hitboxes[0] });
    const errors = validateCharacter(bad);
    assert.ok(errors.some((e) => e.message.includes('duplicate hitbox id')));
  });

  it('rejects negative damage on a hitbox', () => {
    const bad = clone();
    const activeWindow = bad.moves[0]!.windows.find((w: { kind: string }) => w.kind === 'active') as unknown as
      | { hitboxes: Record<string, unknown>[] }
      | undefined;
    activeWindow!.hitboxes[0]!.damage = -1;
    const errors = validateCharacter(bad);
    assert.ok(errors.some((e) => e.message.includes('damage must be >= 0')));
  });

  it('rejects non-positive hurtbox dimensions', () => {
    const bad = clone();
    bad.hurtboxWidth = 0;
    const errors = validateCharacter(bad);
    assert.ok(errors.some((e) => e.path === 'hurtboxWidth/hurtboxHeight'));
  });

  it('assertValidCharacter throws with all error paths listed', () => {
    const bad = clone();
    bad.weight = -fromFloat(1);
    bad.moves = [];
    assert.throws(() => assertValidCharacter(bad), /invalid character data/);
  });
});

describe('validateItemSet: the shipped item set', () => {
  it('has no validation errors', () => {
    assert.deepEqual(validateItemSet(BASH_FIGHTER_ITEM_SET), []);
  });

  it('assertValidItemSet does not throw', () => {
    assert.doesNotThrow(() => assertValidItemSet(BASH_FIGHTER_ITEM_SET));
  });
});

describe('validateItemSet: error cases', () => {
  it('rejects a thrown item with no projectile speed', () => {
    const bad = JSON.parse(JSON.stringify(BASH_FIGHTER_ITEM_SET));
    bad[0].projectileSpeed = 0;
    const errors = validateItemSet(bad);
    assert.ok(errors.some((e) => e.path.includes('projectileSpeed')));
  });

  it('rejects a duplicate item id', () => {
    const bad = JSON.parse(JSON.stringify(BASH_FIGHTER_ITEM_SET));
    bad[1].id = bad[0].id;
    const errors = validateItemSet(bad);
    assert.ok(errors.some((e) => e.message.startsWith('duplicate item id')));
  });
});

describe('validateHazardConfig: the shipped hazard', () => {
  it('has no validation errors', () => {
    assert.deepEqual(validateHazardConfig(BASH_FIGHTER_HAZARD), []);
  });

  it('assertValidHazardConfig does not throw', () => {
    assert.doesNotThrow(() => assertValidHazardConfig(BASH_FIGHTER_HAZARD));
  });

  it('rejects a spawn interval min greater than max', () => {
    const bad = { ...BASH_FIGHTER_HAZARD, spawnIntervalMinTicks: 999999 };
    const errors = validateHazardConfig(bad);
    assert.ok(errors.some((e) => e.path.includes('spawnInterval')));
  });
});

// A writable copy of a shipped arena, so a test can break exactly one thing.
type MutableArena = Omit<ArenaData, 'platforms' | 'spawnPoints'> & {
  platforms: Platform[];
  spawnPoints: SpawnPoint[];
};

function cloneArena(): MutableArena {
  return JSON.parse(JSON.stringify(BATTLE_ROYALE_20_ARENA));
}

describe('validateArena: error cases', () => {
  it('the shipped arena it clones is valid to begin with', () => {
    assert.deepEqual(validateArena(cloneArena()), []);
  });

  it('rejects an empty arena name', () => {
    const bad = cloneArena();
    bad.name = '   ';
    assert.deepEqual(validateArena(bad), [{ path: 'name', message: 'arena name must be non-empty' }]);
  });

  it('rejects an arena with no platforms', () => {
    const bad = cloneArena();
    bad.platforms = [];
    assert.deepEqual(validateArena(bad), [
      { path: 'platforms', message: 'arena must define at least one platform' },
    ]);
  });

  it('rejects a platform whose minX is not below its maxX', () => {
    const bad = cloneArena();
    const p = bad.platforms[1]!;
    bad.platforms[1] = { ...p, minX: p.maxX, maxX: p.minX };
    assert.deepEqual(validateArena(bad), [{ path: 'platforms[1]', message: 'platform minX must be < maxX' }]);
  });

  it('rejects an inverted horizontal blast zone', () => {
    const bad = cloneArena();
    [bad.blastMinX, bad.blastMaxX] = [bad.blastMaxX, bad.blastMinX];
    assert.deepEqual(validateArena(bad)[0], {
      path: 'blastMinX/blastMaxX',
      message: 'blastMinX must be < blastMaxX',
    });
  });

  it('rejects an inverted vertical blast zone', () => {
    const bad = cloneArena();
    [bad.blastMinY, bad.blastMaxY] = [bad.blastMaxY, bad.blastMinY];
    assert.deepEqual(validateArena(bad)[0], {
      path: 'blastMinY/blastMaxY',
      message: 'blastMinY must be < blastMaxY',
    });
  });

  it('rejects a platform that lies outside the blast zone', () => {
    const bad = cloneArena();
    bad.platforms[0] = { ...bad.platforms[0]!, y: bad.blastMaxY + fromInt(1) };
    assert.deepEqual(validateArena(bad), [
      { path: 'platforms', message: 'a platform lies outside the blast zone rectangle' },
    ]);
  });

  it('rejects an arena with no spawn points', () => {
    const bad = cloneArena();
    bad.spawnPoints = [];
    assert.deepEqual(validateArena(bad), [
      { path: 'spawnPoints', message: 'arena must define at least one spawn point' },
    ]);
  });

  it('rejects a spawn point outside the blast zone', () => {
    const bad = cloneArena();
    bad.spawnPoints[2] = { ...bad.spawnPoints[2]!, x: bad.blastMinX - fromInt(1) };
    assert.deepEqual(validateArena(bad), [
      { path: 'spawnPoints[2]', message: 'spawn point lies outside the blast zone rectangle' },
    ]);
  });

  it('assertValidArena throws with the arena name and each error path', () => {
    const bad = cloneArena();
    bad.spawnPoints = [];
    assert.throws(
      () => assertValidArena(bad),
      (err: Error) =>
        err.message.startsWith('invalid arena data for ' + bad.name) &&
        err.message.includes('spawnPoints: arena must define at least one spawn point'),
    );
  });
});
