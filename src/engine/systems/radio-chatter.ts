/**
 * Radio chatter: short situational lines outside mission script (hit, lurcher rush, streak, low ammo, pickups…).
 * Only when the radio is idle (hud.radio ifIdle); does not interrupt mission lines; cooldowns in radio-gate.ts.
 */
import type { GameContext } from '../context';
import { GameEvents } from '../core/events';
import { translate, translateFor, type MessageKey } from '../../i18n';
import { createChatterGate, type ChatterKey } from './radio-gate';
import type { RadioMood } from './radio-dsp';

/** Seconds without relay progress before nudging to check the compass. */
const IDLE_SEC = 75;
/** Kill streak window and count. */
const STREAK_WINDOW_SEC = 6,
  STREAK_COUNT = 3;

const LINES: Record<ChatterKey, readonly MessageKey[]> = {
  hit: ['ui.chat.hit0', 'ui.chat.hit1'],
  lurcher: ['ui.chat.lurcher'],
  spotters: ['ui.chat.spotters'],
  streak: ['ui.chat.streak'],
  melee: ['ui.chat.melee'],
  ammoLow: ['ui.chat.ammoLow'],
  med: ['ui.chat.med'],
  ammo: ['ui.chat.ammo'],
  idle: ['ui.chat.idle'],
  recovered: ['ui.chat.recovered'],
  dead: ['ui.chat.dead'],
};

const MOOD_BY_KEY: Record<ChatterKey, RadioMood> = {
  hit: 'urgent',
  lurcher: 'urgent',
  spotters: 'urgent',
  ammoLow: 'urgent',
  dead: 'fatal',
  streak: 'tactical',
  melee: 'tactical',
  med: 'tactical',
  ammo: 'tactical',
  idle: 'briefing',
  recovered: 'tactical',
};

type ChatterHost = {
  events: { on(event: string, fn: (payload?: unknown) => void): void };
  time?: { t: number };
  hud?: {
    radio?: (
      text: string,
      secs?: number,
      opts?: { ifIdle?: boolean; fallbackText?: string; mood?: RadioMood },
    ) => boolean;
  };
  player?: { health: number; maxHealth: number; alive: boolean };
  weapon?: { ammo?: number; reserve?: number };
};

export const createRadioChatter = function createRadioChatter(raw: GameContext) {
  const ctx = raw as unknown as ChatterHost,
    gate = createChatterGate();
  // Local clock: only advances in update (intro and playing); pause and title do not count
  let playT = 0;
  const now = (): number => playT;
  let runStart = 0,
    lastProgress = 0,
    relaysLeft = true,
    lowSeen = false,
    kills: number[] = [],
    spotterSpawns: number[] = [],
    variant = 0;

  const say = (key: ChatterKey, secs = 3): void => {
    const t = now();
    if (!gate.canSay(key, t)) return;
    const keys = LINES[key];
    const msg = keys[variant++ % keys.length] ?? keys[0] ?? 'ui.chat.idle';
    const text = translate(msg);
    // Death line does not wait for idle radio
    if (
      ctx.hud?.radio?.(text, secs, {
        ifIdle: key !== 'dead',
        fallbackText: translateFor('en', msg),
        mood: MOOD_BY_KEY[key],
      })
    ) {
      gate.mark(key, t);
    }
  };

  const resetRun = (): void => {
    gate.reset();
    runStart = lastProgress = now();
    relaysLeft = true;
    lowSeen = false;
    kills = [];
    spotterSpawns = [];
  };

  ctx.events.on(GameEvents.GameState, (payload): void => {
    const p = payload as { state?: string; prev?: string } | undefined;
    if (p?.state === 'intro' || (p?.state === 'playing' && p.prev !== 'paused')) resetRun();
  });
  ctx.events.on(GameEvents.PlayerHit, (): void => {
    const player = ctx.player;
    // Low HP uses mission line ui.radioLow; here only when still holding up
    if (player && player.health > player.maxHealth * 0.4) say('hit');
  });
  ctx.events.on(GameEvents.EnemyTelegraph, (payload): void => {
    if ((payload as { melee?: boolean } | undefined)?.melee) say('lurcher', 3.2);
  });
  ctx.events.on(GameEvents.EnemySpawn, (payload): void => {
    const enemy = (payload as { enemy?: { type?: string } } | undefined)?.enemy;
    const t = now();
    // Ignore the opening wave; speak only when two more arrive in a short window
    if (enemy?.type !== 'spotter' || t - runStart < 20) return;
    spotterSpawns = [...spotterSpawns.filter((s) => t - s < 6), t];
    if (spotterSpawns.length >= 2) say('spotters');
  });
  ctx.events.on(GameEvents.PlayerHitEnemy, (payload): void => {
    const hit = payload as { melee?: boolean; killed?: boolean } | undefined;
    if (hit?.melee && hit.killed) say('melee', 2.4);
  });
  ctx.events.on(GameEvents.EnemyKilled, (): void => {
    const t = now();
    kills = [...kills.filter((k) => t - k < STREAK_WINDOW_SEC), t];
    if (kills.length >= STREAK_COUNT) {
      say('streak', 2.4);
      kills = [];
    }
  });
  ctx.events.on(GameEvents.Pickup, (payload): void => {
    say((payload as { kind?: string } | undefined)?.kind === 'med' ? 'med' : 'ammo', 2.4);
  });
  ctx.events.on(GameEvents.ObjectiveProgress, (): void => {
    lastProgress = now();
  });
  ctx.events.on(GameEvents.ObjectiveDone, (): void => {
    lastProgress = now();
  });
  ctx.events.on(GameEvents.ObjectiveAll, (): void => {
    relaysLeft = false;
  });
  ctx.events.on(GameEvents.PlayerDead, (): void => {
    // game clears the radio queue on the same death event (subscribes later), so queue after this turn;
    // HUD is hidden on death — line is voice-only
    setTimeout((): void => say('dead', 3), 0);
  });

  return {
    /** Per-frame during intro and playing (boot game loop). */
    update(dt: number): void {
      playT += dt;
      const t = now(),
        player = ctx.player,
        weapon = ctx.weapon;
      if (!player?.alive) return;
      if (relaysLeft && t - lastProgress > IDLE_SEC) {
        say('idle');
        lastProgress = t;
      }
      if (weapon && weapon.reserve === 0 && (weapon.ammo ?? 0) <= 8) say('ammoLow', 3.2);
      if (player.health < player.maxHealth * 0.35) lowSeen = true;
      else if (lowSeen && player.health >= player.maxHealth * 0.9) {
        say('recovered', 2.4);
        lowSeen = false;
      }
    },
  };
};
