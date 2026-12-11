/**
 * Canonical game event names.
 *
 * Emit / listen only through these constants so string drift cannot silently
 * break HUD, audio, FX, or combat wiring. Source guard in guards.test.ts
 * asserts every `events.emit('…')` / `events.on('…')` literal is listed here.
 *
 * Pattern matches industry Three.js FPS contracts (Claude-of-Duty event table).
 */

export const GameEvents = {
  // Player
  PlayerHit: 'player:hit',
  PlayerDead: 'player:dead',
  PlayerJump: 'player:jump',
  PlayerLand: 'player:land',
  PlayerRescued: 'player:rescued',
  PlayerStep: 'player:step',
  PlayerHitEnemy: 'player:hitEnemy',
  /** Player hit a level objective (finale mast core): { destroyed }. */
  PlayerHitTarget: 'player:hitTarget',
  /** Picked up a pickup: { kind: 'ammo' | 'med', amount, pos }. */
  Pickup: 'player:pickup',

  // Weapon
  WeaponFire: 'weapon:fire',
  WeaponReload: 'weapon:reload',
  WeaponDry: 'weapon:dry',
  WeaponMelee: 'weapon:melee',
  /** Fire mode changed: { mode: 'auto' | 'semi' }. */
  WeaponFireMode: 'weapon:fireMode',
  /** Weapon switch holster/draw: { phase: 'holster' | 'draw', id, weaponClass }. */
  WeaponEquip: 'weapon:equip',
  /** Launched an underbarrel grenade: { pos }. */
  WeaponLaunch: 'weapon:launch',
  /** EMP blast: { pos, spotters, lurchers } (spotters downed, lurchers stunned). */
  EmpBlast: 'weapon:empBlast',

  // Enemies
  EnemyHit: 'enemy:hit',
  EnemyKilled: 'enemy:killed',
  EnemyTelegraph: 'enemy:telegraph',
  EnemyFire: 'enemy:fire',
  EnemyMelee: 'enemy:melee',
  EnemyStep: 'enemy:step',
  EnemyAlert: 'enemy:alert',
  EnemySpawn: 'enemy:spawn',

  // Combat / world FX
  Impact: 'impact',
  Explosion: 'explosion',
  Thunder: 'thunder',

  // Input
  InputLock: 'input:lock',

  // Mission / game flow
  GameState: 'game:state',
  ObjectiveProgress: 'objective:progress',
  ObjectiveDone: 'objective:done',
  ObjectiveAll: 'objective:all',
  ExtractionReached: 'extraction:reached',

  // Render / quality
  QualityAuto: 'quality:auto',

  // FX / audio shells
  ShellBounce: 'shell:bounce',

  // UI / radio
  RadioLine: 'radio:line',
  LocaleChanged: 'locale:changed',
  UiClick: 'ui:click',
  UiHover: 'ui:hover',
} as const;

export type GameEventName = (typeof GameEvents)[keyof typeof GameEvents];
