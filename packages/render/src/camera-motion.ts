// Measures how much the in-match camera moves during a real 20-bot Timed
// Brawl on every stage: pan speed (screen px/s), zoom rate (|d ln scale|/s)
// and "jerks" (frames panning faster than 1000 px/s). Uses the real
// computeCamera + matchCameraConfig the renderer uses, at the desktop canvas
// size production draws (1080x720). Deterministic.
//
// Extracted from scripts/camera-motion-metrics.mjs (#135) so the same
// measurement backs both that script's table and the CI guard in
// packages/render/test/camera-motion.test.ts. Pixi-free: it only touches
// packages/sim (Sim + the bots), packages/content (the stage list) and the
// pure camera/framing/arena-adapter modules here.
//
// Bot characters are passed in rather than drawn here: the one mirror of
// server/src/rooms.ts's bot-fill draw lives in
// scripts/lib/bot-character-assignment.mjs, and packages/content's
// match-sim.ts explains why there is deliberately no second copy in a
// package.
import {
  Sim,
  BotController,
  BotDifficulty,
  deriveBotSeed,
  fixed as fx,
  type CharacterData,
} from '@bash-fighter/sim';
import { ALL_ARENAS, type ArenaEntry } from '@bash-fighter/content';
import { arenaDataToStageBounds } from './arena-adapter.ts';
import { computeCamera, resetCameraSmoothing, type CameraView } from './camera.ts';
import { matchCameraConfig } from './framing.ts';

const N = 20;
const VW = 1080;
const VH = 720;
const DT = 1000 / 60;
/** Screen px/s above which one frame's pan counts as a jerk. */
export const JERK_PX_S = 1000;

export interface CameraMotionStats {
  panMean: number;
  panP95: number;
  panMax: number;
  zoomMean: number;
  zoomP95: number;
  jerksPerMin: number;
  groundedOffPct: number;
  localOffPct: number;
}

export interface CameraMotionRow extends CameraMotionStats {
  stage: string;
}

export interface CameraMotionResult {
  /** One row per stage, in ALL_ARENAS order. */
  rows: CameraMotionRow[];
  /** Plain mean of each column across `rows` (the table's ALL line). */
  all: CameraMotionStats;
}

export interface MeasureCameraMotionOptions {
  /** Simulated match length per stage. Default 60. */
  seconds?: number;
  /** Stage i is seeded seedBase + i. Default 9100. */
  seedBase?: number;
  /** Per-seat characters for a match seed, e.g. scripts/lib's
   * assignServerCharacters. Required: the bots must be armed the way the
   * real server arms them for the numbers to mean anything. */
  assignCharacters: (matchSeed: number, numFighters: number) => readonly CharacterData[];
  /** Stages to measure. Default ALL_ARENAS. */
  arenas?: readonly ArenaEntry[];
}

function pct(sorted: number[], p: number): number {
  return sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))]!;
}

function runStage(
  entry: ArenaEntry,
  seed: number,
  seconds: number,
  assignCharacters: MeasureCameraMotionOptions['assignCharacters'],
): CameraMotionRow {
  const characters = assignCharacters(seed, N);
  const sim = new Sim(seed, N, characters, entry.arena, { winCondition: 'timedKO', timeLimitTicks: seconds * 60 });
  const bots = Array.from({ length: N }, (_, i) => new BotController(i, BotDifficulty.EASY, deriveBotSeed(seed, i)));
  const stage = arenaDataToStageBounds(entry.arena);
  resetCameraSmoothing();
  let prev: CameraView | null = null;
  const pans: number[] = [];
  const zooms: number[] = [];
  let jerks = 0, frames = 0, groundedOff = 0, localOff = 0;
  for (let t = 0; t < seconds * 60; t++) {
    sim.advance(bots.map((b) => b.nextInput(sim)));
    const pos: { x: number; y: number; grounded: boolean }[] = [];
    for (let i = 0; i < N; i++) {
      const f = sim.getFighter(i);
      const y = fx.toFloat(f.posY);
      if (f.eliminated || y < -10000) continue;
      pos.push({ x: fx.toFloat(f.posX), y, grounded: f.grounded });
    }
    if (pos.length === 0) continue;
    const span = Math.max(...pos.map((p) => p.x)) - Math.min(...pos.map((p) => p.x)) + 40;
    const cfg = matchCameraConfig(stage, VW, VH, pos.length, span);
    const cam = computeCamera(pos, cfg, DT, pos[0]);
    const off = (p: { x: number; y: number }) =>
      Math.abs(p.x - cam.centerX) * cam.scale > VW / 2 || Math.abs(p.y - cam.centerY) * cam.scale > VH / 2;
    frames++;
    if (pos.some((p) => p.grounded && off(p))) groundedOff++;
    const me = sim.getFighter(0);
    if (!me.eliminated && fx.toFloat(me.posY) > -10000 && off({ x: fx.toFloat(me.posX), y: fx.toFloat(me.posY) })) localOff++;
    if (prev) {
      const pan = Math.hypot(cam.centerX - prev.centerX, cam.centerY - prev.centerY) * cam.scale * 60;
      pans.push(pan);
      zooms.push(Math.abs(Math.log(cam.scale / prev.scale)) * 60);
      if (pan > JERK_PX_S) jerks++;
    }
    prev = cam;
  }
  pans.sort((a, b) => a - b); zooms.sort((a, b) => a - b);
  const mean = (a: number[]) => a.reduce((s, v) => s + v, 0) / a.length;
  return {
    stage: entry.id,
    panMean: mean(pans),
    panP95: pct(pans, 0.95),
    panMax: pans[pans.length - 1]!,
    zoomMean: mean(zooms),
    zoomP95: pct(zooms, 0.95),
    jerksPerMin: jerks / (seconds / 60),
    groundedOffPct: 100 * groundedOff / frames,
    localOffPct: 100 * localOff / frames,
  };
}

/** Runs one seeded 20-EASY-bot Timed Brawl per stage and measures the
 * camera every frame. Resets the camera's module-level smoothing state
 * before each stage. */
export function measureCameraMotion(opts: MeasureCameraMotionOptions): CameraMotionResult {
  const seconds = opts.seconds ?? 60;
  const seedBase = opts.seedBase ?? 9100;
  const arenas = opts.arenas ?? ALL_ARENAS;
  const rows = arenas.map((e, i) => runStage(e, seedBase + i, seconds, opts.assignCharacters));
  const avg = (k: keyof CameraMotionStats) => rows.reduce((s, r) => s + r[k], 0) / rows.length;
  const all: CameraMotionStats = {
    panMean: avg('panMean'),
    panP95: avg('panP95'),
    panMax: avg('panMax'),
    zoomMean: avg('zoomMean'),
    zoomP95: avg('zoomP95'),
    jerksPerMin: avg('jerksPerMin'),
    groundedOffPct: avg('groundedOffPct'),
    localOffPct: avg('localOffPct'),
  };
  return { rows, all };
}

function formatRow(label: string, r: CameraMotionStats): string {
  return `${label.padEnd(18)} ${r.panMean.toFixed(0).padStart(7)} ${r.panP95.toFixed(0).padStart(6)} ${r.panMax.toFixed(0).padStart(6)} ${r.zoomMean.toFixed(3).padStart(8)} ${r.zoomP95.toFixed(3).padStart(7)} ${r.jerksPerMin.toFixed(1).padStart(9)} ${r.groundedOffPct.toFixed(2).padStart(11)} ${r.localOffPct.toFixed(2).padStart(9)}`;
}

/** The fixed-width table scripts/camera-motion-metrics.mjs prints: a
 * header, one line per stage, then the ALL averages. No trailing newline. */
export function formatCameraMotionTable(result: CameraMotionResult): string {
  return [
    'stage              panMean panP95 panMax zoomMean zoomP95 jerks/min groundedOff% localOff%',
    ...result.rows.map((r) => formatRow(r.stage, r)),
    formatRow('ALL', result.all),
  ].join('\n');
}
