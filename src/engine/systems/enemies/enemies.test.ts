import { describe, expect, it } from 'vitest';
import { Vector3 } from '../../three/binds';
import { segmentGap2 } from './bolts';
import { createPerception, type Senser } from './perception';
import { createTokens, type TokenHolder } from './tokens';
import { ENGAGE, HEARING, TOKENS } from './tuning';

const enemy = (over: Partial<Senser> = {}): Senser => ({
  alive: true,
  type: 'lurcher',
  mode: 'patrol',
  modeT: 0,
  pos: new Vector3(0, 0, 0),
  sensor: new Vector3(0, 1, 0),
  fwd: new Vector3(0, 0, 1),
  los: false,
  seeT: 0,
  noSeeT: 0,
  senseT: 0,
  exposure: 0,
  lastKnown: new Vector3(),
  home: new Vector3(),
  ...over,
});

const world = (playerAt: Vector3, clear = true) => {
  const list: Senser[] = [],
    alerts: { e: Senser; noise: boolean }[] = [],
    stopped: Senser[] = [],
    player = { alive: true, pos: playerAt, eye: playerAt.clone().setY(playerAt.y + 1.6) },
    perception = createPerception({
      rand: () => 0.5,
      player: () => player,
      lineOfSight: () => clear,
      list: () => list,
      stopFiring: (e) => stopped.push(e),
      alerted: (e, noise) => alerts.push({ e, noise }),
    });
  return { list, alerts, stopped, player, perception };
};
const think = (w: ReturnType<typeof world>, e: Senser, seconds: number, reaction = 0.5) => {
  for (let t = 0; t < seconds; t += 1 / 60) w.perception.think(e, 1 / 60, reaction);
};

describe('enemy perception', () => {
  it('a spotter reports the player to patrolling or searching lurchers nearby, and only once each', () => {
    const w = world(new Vector3(0, 0, 10)),
      spotter = enemy({ type: 'spotter', mode: 'engage' }),
      patrol = enemy({ pos: new Vector3(5, 0, 0) }),
      searching = enemy({ pos: new Vector3(-5, 0, 0), mode: 'search', modeT: 3 }),
      looking = enemy({ pos: new Vector3(0, 0, 5), mode: 'investigate', modeT: 2 }),
      far = enemy({ pos: new Vector3(60, 0, 0) }),
      otherSpotter = enemy({ type: 'spotter', pos: new Vector3(3, 0, 0) });
    w.list.push(spotter, patrol, searching, looking, far, otherSpotter);
    w.perception.report(spotter, 25, w.player.pos, 'lurcher', 0, 20);
    expect(patrol.mode).toBe('investigate');
    expect(patrol.lastKnown.z).toBe(10);
    expect(searching.mode).toBe('investigate');
    // The time you've been looking at, the distance, the other kind.
    expect(looking.modeT).toBe(2);
    expect(far.mode).toBe('patrol');
    expect(otherSpotter.mode).toBe('patrol');
    // The patrol is suspicious and alert.
    expect(w.alerts).toEqual([{ e: patrol, noise: true }]);
    // Check back on patrol: 20 s. No more reports, no more reports.
    patrol.mode = 'patrol';
    w.perception.report(spotter, 25, w.player.pos, 'lurcher', 10, 20);
    expect(patrol.mode).toBe('patrol');
    w.perception.report(spotter, 25, w.player.pos, 'lurcher', 21, 20);
    expect(patrol.mode).toBe('investigate');
  });

  it('engages a player in front after the reaction time, and calls nearby mates over', () => {
    const w = world(new Vector3(0, 0, 10)),
      e = enemy(),
      mate = enemy({ pos: new Vector3(5, 0, 0) }),
      far = enemy({ pos: new Vector3(60, 0, 0) });
    w.list.push(e, mate, far);
    think(w, e, 0.3);
    expect(e.mode).toBe('patrol');
    think(w, e, 0.5);
    expect(e.mode).toBe('engage');
    expect(w.alerts).toEqual([{ e, noise: false }]);
    expect(mate.mode).toBe('investigate');
    expect(far.mode).toBe('patrol');
  });

  it('does not see a player behind its back unless very close', () => {
    const behind = world(new Vector3(0, 0, -10)),
      e = enemy();
    behind.list.push(e);
    think(behind, e, 2);
    expect(e.mode).toBe('patrol');
    const close = world(new Vector3(0, 0, -2)),
      f = enemy();
    close.list.push(f);
    think(close, f, 2);
    expect(f.mode).toBe('engage');
  });

  it('loses the player behind cover, searches, then goes back to patrol where it is', () => {
    const w = world(new Vector3(0, 0, 10)),
      e = enemy({ mode: 'engage', pos: new Vector3(3, 0, 4) });
    w.list.push(e);
    (w as { perception: ReturnType<typeof createPerception> }).perception = createPerception({
      rand: () => 0.5,
      player: () => w.player,
      lineOfSight: () => false,
      list: () => w.list,
      stopFiring: (x) => w.stopped.push(x),
      alerted: () => {},
    });
    think(w, e, ENGAGE.loseSight + 0.2);
    expect(e.mode).toBe('search');
    expect(w.stopped).toEqual([e]);
    think(w, e, ENGAGE.searchTime[1] + 0.5);
    expect(e.mode).toBe('patrol');
    expect([e.home.x, e.home.z]).toEqual([3, 4]);
  });

  it('investigates a gunshot within earshot, at the shooter’s feet', () => {
    const w = world(new Vector3(0, 0, 50)),
      near = enemy({ pos: new Vector3(20, 0, 0) }),
      far = enemy({ pos: new Vector3(80, 0, 0) });
    w.list.push(near, far);
    w.perception.alert(new Vector3(0, 1.6, 0), HEARING.gunshot);
    expect(near.mode).toBe('investigate');
    expect(near.lastKnown.y).toBeCloseTo(0, 5);
    expect(w.alerts).toEqual([{ e: near, noise: true }]);
    expect(far.mode).toBe('patrol');
  });
});

describe('attack tokens', () => {
  const holder = (type: string): TokenHolder => ({ type, hasToken: false });

  it('lets only a few fire at once, spaced out', () => {
    let now = 0;
    const tokens = createTokens(
        () => 4,
        () => now,
      ),
      [a, b, c] = [holder('lurcher'), holder('spotter'), holder('lurcher')];
    expect(tokens.request(a)).toBe(true);
    // Just sent one: not without the Gap
    expect(tokens.request(b)).toBe(false);
    now += TOKENS.gap + 0.01;
    expect(tokens.request(b)).toBe(true);
    // It's full.
    now += TOKENS.gap + 0.01;
    expect(tokens.request(c)).toBe(false);
    tokens.release(a);
    expect(tokens.request(c)).toBe(true);
    expect(tokens.held).toBe(TOKENS.max);
  });

  it('gives one more when the field is crowded', () => {
    let now = 0;
    const tokens = createTokens(
      () => TOKENS.crowdAbove + 1,
      () => now,
    );
    for (let k = 0; k < TOKENS.crowdMax; k += 1) {
      expect(tokens.request(holder(k % 2 ? 'spotter' : 'lurcher'))).toBe(true);
      now += TOKENS.gap + 0.01;
    }
    expect(tokens.request(holder('lurcher'))).toBe(false);
  });

  it('turns over to the other kind when it is waiting', () => {
    let now = 0;
    const tokens = createTokens(
        () => 4,
        () => now,
      ),
      [a, b, s] = [holder('lurcher'), holder('lurcher'), holder('spotter')];
    expect(tokens.request(a)).toBe(true);
    // Spotter Drone didn't get it when he came.
    now = TOKENS.gap - 0.1;
    expect(tokens.request(s)).toBe(false);
    // Lurcher Drone asked again: "Lurcher Drone was waiting for Lurcher Drone."
    now = TOKENS.gap + 0.05;
    expect(tokens.request(b)).toBe(false);
    expect(tokens.request(s)).toBe(true);
  });
});

describe('bolt hits', () => {
  it('measures the gap between a bolt’s path and the body', () => {
    const v = (x: number, y: number, z: number) => new Vector3(x, y, z);
    // Cross my body.
    expect(segmentGap2(v(-1, 1, 0), v(1, 1, 0), v(0, 0.35, 0), v(0, 1.5, 0))).toBeCloseTo(0, 6);
    // 0.5 m above the top of the head
    expect(
      Math.sqrt(segmentGap2(v(-1, 2, 0), v(1, 2, 0), v(0, 0.35, 0), v(0, 1.5, 0))),
    ).toBeCloseTo(0.5, 6);
    // Parallel to body, 0.3 m
    expect(
      Math.sqrt(segmentGap2(v(0.3, 0, 0), v(0.3, 2, 0), v(0, 0.35, 0), v(0, 1.5, 0))),
    ).toBeCloseTo(0.3, 6);
    // It stops before you reach it: the closest is to the end of the bullet.
    expect(
      Math.sqrt(segmentGap2(v(-3, 1, 0), v(-1, 1, 0), v(0, 0.35, 0), v(0, 1.5, 0))),
    ).toBeCloseTo(1, 6);
  });
});
