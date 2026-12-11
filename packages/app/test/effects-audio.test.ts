// Unit tests for EffectsAudioBridge (packages/app/src/effects-audio.ts)
// using a fake AudioManager that records which cue names and payloads were
// played. Covers all EffectEvent variants, empty-event no-op, own/landed/
// spectator context handling, and character weight lookup.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fixed as fx, FighterStateId, type CharacterData, type FighterSnapshot } from '@bash-fighter/sim';
import type { AudioManager, HitSoundInput } from '@bash-fighter/audio';
import { EffectsAudioBridge } from '../src/effects-audio.ts';
import type { EffectEvent } from '../src/effects-events.ts';

interface RecordedCue {
  name: string;
  args: unknown[];
}

function createFakeAudio() {
  const cues: RecordedCue[] = [];
  const audio = {
    playHit(input: HitSoundInput): void {
      cues.push({ name: 'playHit', args: [input] });
    },
    playElimination(isOwn: boolean): void {
      cues.push({ name: 'playElimination', args: [isOwn] });
    },
    playKnockout(): void {
      cues.push({ name: 'playKnockout', args: [] });
    },
    playItemPickup(isOwn?: boolean): void {
      cues.push({ name: 'playItemPickup', args: [isOwn] });
    },
    playItemUse(): void {
      cues.push({ name: 'playItemUse', args: [] });
    },
    playJump(isOwn?: boolean): void {
      cues.push({ name: 'playJump', args: [isOwn] });
    },
    playFinalTwo(): void {
      cues.push({ name: 'playFinalTwo', args: [] });
    },
    playVictory(): void {
      cues.push({ name: 'playVictory', args: [] });
    },
  };
  return {
    cues,
    audio: audio as unknown as AudioManager,
  };
}

function baseFighter(overrides: Partial<FighterSnapshot> = {}): FighterSnapshot {
  return {
    posX: fx.fromFloat(0),
    posY: fx.fromFloat(0),
    velX: fx.fromFloat(0),
    velY: fx.fromFloat(0),
    state: FighterStateId.IDLE,
    facing: 1,
    grounded: true,
    moveId: -1,
    moveFrame: 0,
    hitstopTicks: 0,
    percent: fx.fromFloat(0),
    stocks: 3,
    shieldHealth: fx.fromFloat(100),
    shieldStun: 0,
    hitstun: 0,
    koCount: 0,
    deathCount: 0,
    invulnTicks: 0,
    eliminated: false,
    eliminatedTick: -1,
    placement: 0,
    jumpsUsed: 0,
    inRingDanger: false,
    lastAttacker: -1,
    ...overrides,
  };
}

function makeCharacter(weightFloat: number): CharacterData {
  return { weight: fx.fromFloat(weightFloat) } as CharacterData;
}

test('consume plays nothing and returns empty queues when there are no events', () => {
  const { cues, audio } = createFakeAudio();
  const bridge = new EffectsAudioBridge(audio);

  const result = bridge.consume([], [baseFighter(), baseFighter()]);

  assert.deepEqual(cues, []);
  assert.deepEqual(result, { hitEffects: [], eliminationEffects: [] });
});

test('hit event plays playHit once with weight, own/landed flags, seed, and emits hitEffect', () => {
  const { cues, audio } = createFakeAudio();
  const bridge = new EffectsAudioBridge(audio);
  bridge.setContext([makeCharacter(85), makeCharacter(120), makeCharacter(100)], 0);

  const fighters = [
    baseFighter({ posX: fx.fromFloat(10), posY: fx.fromFloat(20) }),
    baseFighter({ posX: fx.fromFloat(30), posY: fx.fromFloat(40) }),
    baseFighter({ posX: fx.fromFloat(50), posY: fx.fromFloat(60) }),
  ];

  // Local player (0) lands a hit on fighter 1.
  const landedHit: EffectEvent = {
    type: 'hit',
    fighterIndex: 1,
    strength: 0.75,
    strong: true,
    medium: false,
    damage: 14,
    dirX: 0.6,
    dirY: 0.8,
    attackerIndex: 0,
  };
  const res1 = bridge.consume([landedHit], fighters);
  assert.equal(cues.length, 1);
  assert.equal(cues[0]?.name, 'playHit');
  assert.deepEqual(cues[0]?.args[0], {
    damage: 14,
    strength: 0.75,
    weight: 120,
    isOwn: true,
    landed: true,
    seed: 1 * 7919 + 14 * 1000,
  });
  assert.deepEqual(res1.hitEffects, [
    {
      fighterIndex: 1,
      worldX: 30,
      worldY: 40,
      dirX: 0.6,
      dirY: 0.8,
      strength: 0.75,
      strong: true,
      landed: true,
    },
  ]);

  // Another fighter (2) hits another fighter (1): neither own nor landed.
  cues.length = 0;
  bridge.consume([{ ...landedHit, attackerIndex: 2 }], fighters);
  assert.equal(cues.length, 1);
  assert.deepEqual(cues[0]?.args[0], {
    damage: 14,
    strength: 0.75,
    weight: 120,
    isOwn: false,
    landed: false,
    seed: 1 * 7919 + 14 * 1000,
  });

  // Missing fighter snapshot skips both audio and visual effect.
  cues.length = 0;
  const resMissing = bridge.consume([{ ...landedHit, fighterIndex: 99 }], fighters);
  assert.deepEqual(cues, []);
  assert.deepEqual(resMissing.hitEffects, []);
});

test('block event plays playHit once as a shield hit', () => {
  const { cues, audio } = createFakeAudio();
  const bridge = new EffectsAudioBridge(audio);
  bridge.setContext([], 1);

  bridge.consume([{ type: 'block', fighterIndex: 1 }], [baseFighter(), baseFighter()]);

  assert.equal(cues.length, 1);
  assert.equal(cues[0]?.name, 'playHit');
  assert.deepEqual(cues[0]?.args[0], {
    damage: 0,
    strength: 0.5,
    isShield: true,
    isOwn: true,
    seed: 1 * 104729,
  });
});

test('eliminated event plays playElimination once and emits eliminationEffect when snapshot exists', () => {
  const { cues, audio } = createFakeAudio();
  const bridge = new EffectsAudioBridge(audio);
  bridge.setContext([], 0);

  const fighters = [baseFighter({ posX: fx.fromFloat(12), posY: fx.fromFloat(-8) }), baseFighter()];
  const res = bridge.consume([{ type: 'eliminated', fighterIndex: 0 }], fighters);

  assert.deepEqual(cues, [{ name: 'playElimination', args: [true] }]);
  assert.deepEqual(res.eliminationEffects, [{ worldX: 12, worldY: -8 }]);

  cues.length = 0;
  const resOther = bridge.consume([{ type: 'eliminated', fighterIndex: 1 }], fighters);
  assert.deepEqual(cues, [{ name: 'playElimination', args: [false] }]);
  assert.equal(resOther.eliminationEffects.length, 1);
});

test('knockout event plays playKnockout only for the local fighter', () => {
  const { cues, audio } = createFakeAudio();
  const bridge = new EffectsAudioBridge(audio);
  bridge.setContext([], 0);

  bridge.consume([{ type: 'knockout', fighterIndex: 1 }], [baseFighter(), baseFighter()]);
  assert.deepEqual(cues, []);

  bridge.consume([{ type: 'knockout', fighterIndex: 0 }], [baseFighter(), baseFighter()]);
  assert.deepEqual(cues, [{ name: 'playKnockout', args: [] }]);

  // Spectator (-1) never gets local knockout cue.
  cues.length = 0;
  bridge.setContext([], -1);
  bridge.consume([{ type: 'knockout', fighterIndex: 0 }], [baseFighter()]);
  assert.deepEqual(cues, []);
});

test('itemPickup, itemUse, jump, finalTwo, and victory each play their cue once', () => {
  const { cues, audio } = createFakeAudio();
  const bridge = new EffectsAudioBridge(audio);
  bridge.setContext([], 0);

  const events: EffectEvent[] = [
    { type: 'itemPickup', fighterIndex: 0 },
    { type: 'itemPickup', fighterIndex: 2 },
    { type: 'itemUse', slot: 0 },
    { type: 'jump', fighterIndex: 0 },
    { type: 'jump', fighterIndex: 1 },
    { type: 'finalTwo' },
    { type: 'victory', fighterIndex: 0 },
  ];

  bridge.consume(events, [baseFighter(), baseFighter(), baseFighter()]);

  assert.deepEqual(cues, [
    { name: 'playItemPickup', args: [true] },
    { name: 'playItemPickup', args: [false] },
    { name: 'playItemUse', args: [] },
    { name: 'playJump', args: [true] },
    { name: 'playJump', args: [false] },
    { name: 'playFinalTwo', args: [] },
    { name: 'playVictory', args: [] },
  ]);
});
