import { describe, expect, it } from 'vitest';
import { GameEvents } from '../core/events';
import { createRunFacts } from './run-facts';

const bus = () => {
  const handlers = new Map<string, ((p?: unknown) => void)[]>();
  return {
    on: (e: string, fn: (p?: unknown) => void) =>
      void handlers.set(e, [...(handlers.get(e) ?? []), fn]),
    emit: (e: string, p?: unknown) => handlers.get(e)?.forEach((fn) => fn(p)),
  };
};

describe('run facts', () => {
  it('counts shots by mode, melee kills, pickups and a quick spotter triple', () => {
    const events = bus();
    let t = 0,
      mode = 'auto';
    const facts = createRunFacts(
      events,
      () => t,
      () => mode,
    );
    events.emit(GameEvents.WeaponFire);
    mode = 'semi';
    events.emit(GameEvents.WeaponFire);
    // Melee pressed but miss, then gun kill — not a melee kill
    events.emit(GameEvents.WeaponMelee);
    t = 0.3;
    events.emit(GameEvents.EnemyKilled, { enemy: { type: 'lurcher' } });
    events.emit(GameEvents.PlayerHitEnemy, { killed: true });
    // Melee hit that killed
    events.emit(GameEvents.EnemyKilled, { enemy: { type: 'lurcher' } });
    events.emit(GameEvents.PlayerHitEnemy, { killed: true, melee: true });
    for (const at of [10, 12, 14.5]) {
      t = at;
      events.emit(GameEvents.EnemyKilled, { enemy: { type: 'spotter' } });
    }
    events.emit(GameEvents.Pickup, { kind: 'ammo' });
    expect(facts.snapshot()).toEqual({
      shots: 2,
      autoShots: 1,
      kills: 5,
      meleeKills: 1,
      pickups: 1,
      spotterTriple: true,
    });
    facts.reset();
    expect(facts.snapshot()).toEqual({
      shots: 0,
      autoShots: 0,
      kills: 0,
      meleeKills: 0,
      pickups: 0,
      spotterTriple: false,
    });
  });

  it('does not count spotters spread over more than 5 s', () => {
    const events = bus();
    let t = 0;
    const facts = createRunFacts(
      events,
      () => t,
      () => 'auto',
    );
    for (const at of [0, 3, 6]) {
      t = at;
      events.emit(GameEvents.EnemyKilled, { enemy: { type: 'spotter' } });
    }
    expect(facts.snapshot().spotterTriple).toBe(false);
  });
});
