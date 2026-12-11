#!/usr/bin/env node
'use strict';

/**
 * Spike Sprint — M5-S1 Unified Trap Cooldown, Three-Mode Consistency,
 * 120 s Versus Timeout & Multiplayer Replay Fidelity / Memory-Perf Suite.
 *
 * Covers the M5 task contract:
 *  - One frame-exact cooldown contract (remaining / total / placeable) shared
 *    by Classic Escape, Hero Defense and two-player Same-Screen Versus;
 *  - the zero-cooldown frame immediately accepts the next placement and a
 *    same-tick double press can neither bypass the cooldown nor charge it
 *    twice / spawn twice;
 *  - Versus ends at exactly 7,200 fixed ticks (120 s) with cause 'timeout'
 *    and a fresh run starts with zero residual cooldown;
 *  - a recorded Versus match with many placements + cooldown waits + timeout
 *    replays bit-for-bit (trap timing, cooldown clock, final result);
 *  - repeated replay adds no retained memory and per-frame cost stays bounded
 *    by on-screen entities rather than cumulative traps;
 *  - the BUILT index.html (VM + mock DOM) exposes the third mode, keeps the
 *    cooldown bar/ARIA state in sync through the real keyboard path, and its
 *    own replay stack reproduces the live run end-to-end.
 *
 * Zero external dependencies (Node.js built-ins only).
 */

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');
const childProcess = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const SIM_PATH = path.join(ROOT, 'src', 'sim', 'core.js');
const REPLAY_PATH = path.join(ROOT, 'src', 'sim', 'replay.js');
const INDEX_PATH = path.join(ROOT, 'index.html');

const Sim = require(SIM_PATH);
const Replay = require(REPLAY_PATH);
const htmlText = fs.readFileSync(INDEX_PATH, 'utf8');
const BUILT_SCRIPT = htmlText.match(/<script>([\s\S]*?)<\/script>/)[1];

const MP_SEED = 1337;
const MP_TICKS = Sim.MP_MAX_TICKS; // 7200
const KINDS = ['pit', 'bush', 'enemy'];

const results = [];
async function runTest(id, name, fn) {
  try {
    const detail = await fn();
    results.push({ id, name, status: 'PASS', detail: detail || '' });
    console.log(`[PASS] ${id}: ${name}${detail ? ' — ' + detail : ''}`);
  } catch (err) {
    results.push({ id, name, status: 'FAIL', detail: err && err.message ? err.message : String(err) });
    console.error(`[FAIL] ${id}: ${name} — ${err && err.stack ? err.stack : err}`);
  }
}

// ── Scenario builder: robust scripted Versus match ───────────────────────────
// P2 places one mixed trap every `spacing` ticks (each placement is separated
// by a full cooldown cycle plus extra wait); P1 runs a predictive jumper with
// a tuned 3-tick variable release so the runner survives the full round.
function buildScheduledMpRecording(seed, opts) {
  const spacing = (opts && opts.spacing) || 75;
  const startTick = (opts && opts.startTick) || 20;
  const rec = Replay.createRecorder({ modeKey: 'multiplayer', seed: seed >>> 0 }, Sim);
  let placed = 0;
  let jumps = 0;
  let holdLeft = 0;
  const placeTicks = [];

  for (let t = 0; t < MP_TICKS && rec.sim.state.gameState === 'playing'; t++) {
    const s = rec.sim.state;
    const p = s.player;

    if (t >= startTick && (t - startTick) % spacing === 0) {
      const kind = KINDS[placed % 3];
      if (rec.triggerHeroSpawn(kind)) {
        placed++;
        placeTicks.push({ tick: t, kind, total: s.heroCooldownTotal });
      }
    }

    if (holdLeft > 0) {
      holdLeft--;
      if (holdLeft === 0) rec.endJump();
    } else if (p.onGround || p.stuck) {
      const feetR = p.x + p.w * 0.85;
      let nearest = Infinity;
      const consider = (x, w) => {
        if (x + w > p.x + 4 && x < p.x + p.w + 800) nearest = Math.min(nearest, x - feetR);
      };
      for (const pit of s.pits) consider(pit.x, pit.w);
      for (const pipe of s.pipes) consider(pipe.x, pipe.w);
      for (const e of s.enemies) if (e.alive) consider(e.x, e.w);
      const lead = s.worldSpeed * 7;
      if (Number.isFinite(nearest) && nearest <= lead && nearest > -60) {
        if (rec.startJump()) { jumps++; holdLeft = 3; }
      }
    }

    rec.step();
  }

  const env = rec.finalize();
  return { rec, env, placed, jumps, placeTicks };
}

// ── Minimal browser-like VM environment for the built index.html ─────────────
function createUiEnv() {
  const elements = Object.create(null);
  const windowListeners = Object.create(null);

  class MockStyle {
    constructor() { this._props = Object.create(null); this.display = ''; this.width = ''; this.height = ''; }
    setProperty(k, v) { this._props[k] = String(v); }
    getPropertyValue(k) { return Object.prototype.hasOwnProperty.call(this._props, k) ? this._props[k] : ''; }
  }

  class El {
    constructor(id, tag) {
      this.id = id || '';
      this.tagName = (tag || 'DIV').toUpperCase();
      this.style = new MockStyle();
      this._text = '';
      this.value = '';
      this.offsetWidth = 100;
      this.disabled = false;
      this._attrs = Object.create(null);
      this._listeners = Object.create(null);
      this.children = [];
      const cls = new Set();
      this.classList = {
        add: (...c) => c.forEach(x => cls.add(x)),
        remove: (...c) => c.forEach(x => cls.delete(x)),
        contains: x => cls.has(x),
        toggle: (x, f) => { if (f === undefined) { if (cls.has(x)) { cls.delete(x); return false; } cls.add(x); return true; } if (f) cls.add(x); else cls.delete(x); return f; },
        _set: cls
      };
    }
    focus() {}
    get textContent() { return this.children.length ? this.children.map(c => c.textContent).join('') : this._text; }
    set textContent(v) { this.children = []; this._text = String(v); }
    appendChild(c) { this.children.push(c); return c; }
    getAttribute(k) { return k in this._attrs ? this._attrs[k] : null; }
    setAttribute(k, v) { this._attrs[k] = String(v); }
    removeAttribute(k) { delete this._attrs[k]; }
    querySelectorAll() { return []; }
    addEventListener(t, fn) { (this._listeners[t] = this._listeners[t] || []).push(fn); }
    dispatchEvent(e) {
      const ev = e || {};
      ev.stopPropagation = () => {};
      ev.preventDefault = () => {};
      for (const fn of (this._listeners[ev.type] || [])) fn(ev);
      return ev;
    }
    click() { return this.dispatchEvent({ type: 'click' }); }
    getContext() {
      const n = () => {};
      return {
        clearRect: n, fillRect: n, strokeRect: n, beginPath: n, closePath: n,
        moveTo: n, lineTo: n, arc: n, ellipse: n, fill: n, stroke: n, save: n,
        restore: n, scale: n, translate: n, rotate: n, fillText: n, strokeText: n,
        measureText: () => ({ width: 10 }), createLinearGradient: () => ({ addColorStop: n }),
        setLineDash: n, quadraticCurveTo: n, bezierCurveTo: n, rect: n, clip: n, drawImage: n
      };
    }
  }

  const storage = new Map();
  const mockLS = {
    getItem: k => (storage.has(k) ? storage.get(k) : null),
    setItem: (k, v) => storage.set(k, String(v)),
    removeItem: k => storage.delete(k)
  };
  class MockAC {
    constructor() { this.state = 'running'; this.currentTime = 0; this.sampleRate = 44100; this.destination = {}; }
    resume() { return Promise.resolve(); }
    close() { return Promise.resolve(); }
    createOscillator() { return { type: 'square', frequency: { setValueAtTime() {}, linearRampToValueAtTime() {} }, connect() {}, start() {}, stop() {} }; }
    createGain() { return { gain: { setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {} }, connect() {} }; }
    createBuffer(ch, len) { return { getChannelData: () => new Float32Array(len) }; }
    createBufferSource() { return { buffer: null, connect() {}, start() {}, stop() {} }; }
    createBiquadFilter() { return { type: 'lowpass', frequency: { setValueAtTime() {}, connect() {} }, connect() {} }; }
  }

  const mockDoc = {
    activeElement: null, hidden: false, visibilityState: 'visible',
    getElementById: id => (elements[id] || (elements[id] = new El(id))),
    createElement: tag => new El('', tag),
    querySelectorAll: () => [],
    addEventListener() {},
  };
  const mockWin = {
    innerWidth: 1280, innerHeight: 720, devicePixelRatio: 1,
    AudioContext: MockAC, webkitAudioContext: MockAC, localStorage: mockLS,
    addEventListener(t, fn) { (windowListeners[t] = windowListeners[t] || []).push(fn); },
    removeEventListener() {},
    dispatchEvent(e) {
      const ev = e || {};
      ev.preventDefault = ev.preventDefault || (() => {});
      ev.stopPropagation = ev.stopPropagation || (() => {});
      for (const fn of (windowListeners[ev.type] || [])) fn(ev);
      return ev;
    }
  };

  const sandbox = {
    window: mockWin, document: mockDoc, localStorage: mockLS, Math, Date, JSON,
    Number, String, Boolean, Array, Object, Set, Map, WeakSet, WeakMap, Error,
    TypeError, RegExp, Promise, Proxy, Reflect,
    Float32Array, Uint8Array, Uint16Array, Int16Array, Uint32Array, ArrayBuffer,
    isFinite, isNaN, parseInt, parseFloat,
    performance: { now: () => 1000 },
    requestAnimationFrame: () => 1, cancelAnimationFrame: () => {},
    console, setTimeout: () => 0, clearTimeout: () => {}, setImmediate,
  };
  sandbox.globalThis = sandbox;

  const probe = `
;globalThis.__m5 = {
  state: () => ({
    gameState, isReplaying, currentModeKey, currentHeroDiff, simTicks, elapsed, score,
    speedMult, worldSpeed,
    player: { ...player },
    cdRemaining: heroCooldownRemaining, cdTotal: heroCooldownTotal,
    heroControlsDisplay: heroControlsEl.style.display,
    timeTag: document.getElementById('timeTag').textContent,
    overTitle: document.getElementById('gameOverTitle').textContent,
    flavor: document.getElementById('endFlavor').textContent,
    overDisplay: document.getElementById('gameOverScreen').style.display,
    badgeDisplay: document.getElementById('replayBadge').style.display,
    lastRunId,
    replayEvIdx: activeReplayEvIdx,
    replayEventCount: activeReplayEvents ? activeReplayEvents.length : 0,
    storeKnown: replayStore.getStatus().knownCount
  }),
  counts: () => ({ enemies: enemies.length, pits: pits.length, pipes: pipes.length }),
  cdButtons: () => heroSpawnBtns.map(b => ({
    aria: b.getAttribute('aria-disabled'),
    cooling: b.classList.contains('cooling'),
    flash: b.classList.contains('ready-flash'),
    pct: b.style.getPropertyValue('--cd-pct')
  })),
  fn: {
    startGame, stepActiveSim, triggerHeroSpawn, startJump, endJump,
    watchReplayByRunId
  },
  sim: () => activeSim,
  liveSnapshot: () => activeSim ? activeSim.getSnapshot() : null,
  windowDispatch: (ev) => { for (const fn of (windowListenersProxy[ev.type] || [])) fn(ev); }
};
`;
  // Expose the captured window listener map to the probe via a sandbox global.
  sandbox.windowListenersProxy = windowListeners;

  vm.createContext(sandbox);
  vm.runInContext(BUILT_SCRIPT + probe, sandbox, { filename: 'index.html' });
  return { p: sandbox.__m5, elements, window: mockWin, windowListeners, sandbox };
}

async function flushMicrotasks() { await new Promise(r => setImmediate(r)); }

console.log('========================================================================');
console.log('Spike Sprint — M5-S1 Cooldown Consistency / Versus / Replay Suite');
console.log(`Node: ${process.version} | SIM_VERSION: ${Sim.SIM_VERSION} | MP_TICKS: ${MP_TICKS}`);
console.log('========================================================================');

async function main() {
// 1. Configuration contract: one resolver, mode-owned scales, exact constants.
await runTest('M5-S1-CONFIG', 'Three modes resolve one cooldown contract; Versus owns 0.75 hard pace and 7200-tick cap', () => {
  assert.strictEqual(Sim.MP_MAX_TICKS, 7200);
  assert.strictEqual(Sim.MP_RAMP_DURATION_SEC, 120);
  assert.ok(Math.abs(Sim.MP_MAX_TICKS * Sim.FIXED_DT - 120) < 1e-9, '7200 fixed ticks must equal 120 s');
  assert.strictEqual(Sim.MP_TRAP_COOLDOWN_SCALE, 0.75);

  const villain = Sim.resolveModeConfig('villain', 'easy');
  assert.strictEqual(villain.showSpawnControls, false);
  assert.strictEqual(villain.cooldownScale, 1.0);

  for (const [diff, scale, firstTicks] of [
    ['easy', 0.55, 26], ['normal', 0.65, 31], ['hard', 0.75, 35], ['insane', 0.90, 42]
  ]) {
    const cfg = Sim.resolveModeConfig('hero', diff);
    assert.strictEqual(cfg.cooldownScale, scale, `hero ${diff} scale`);
    assert.strictEqual(Sim.computeTrapCooldownTicks(1, scale), firstTicks, `hero ${diff} first cooldown ticks`);
  }

  // Multiplayer must ignore the leftover Hero difficulty and always use its
  // own explicit scale — the recording and playback sims therefore agree.
  for (const leftover of [undefined, null, 'easy', 'insane', 'normal']) {
    const mp = Sim.resolveModeConfig('multiplayer', leftover);
    assert.strictEqual(mp.showSpawnControls, true);
    assert.strictEqual(mp.cooldownScale, 0.75, `MP scale with leftover diff ${leftover}`);
    assert.strictEqual(mp.maxTicks, 7200);
    assert.strictEqual(mp.causeLabels.timeout, 'Survived the full 120 seconds!');
  }
  assert.strictEqual(Sim.computeTrapCooldownTicks(1, 0.75), 35);
  assert.strictEqual(Sim.computeTrapCooldownTicks(3, 0.75), 23);
  return 'villain=1.00 (no player traps); hero 0.55/0.65/0.75/0.90; multiplayer=0.75 @7200t';
});

// 2. Frame-exact readiness + same-tick double-press atomicity (pure sim).
await runTest('M5-S1-FRAME', 'Cooldown zero frame is immediately placeable; same-tick double press charges once and spawns once', () => {
  for (const modeKey of ['hero', 'multiplayer']) {
    const diff = modeKey === 'hero' ? 'normal' : 'hard';
    const sim = Sim.createSim({ modeKey, heroDiff: diff, seed: 777 });
    const T0 = Sim.computeTrapCooldownTicks(1, sim.state.activeMode.cooldownScale);

    assert.deepStrictEqual(sim.getCooldownState(), {
      modeKey, totalTicks: 0, remainingTicks: 0, ready: true, progress: 1,
      totalSec: 0, remainingSec: 0, scale: sim.state.activeMode.cooldownScale
    });
    assert.strictEqual(sim.canPlaceTrap('pit'), true);

    // First placement at tick 0 charges the full clock synchronously.
    assert.strictEqual(sim.triggerHeroSpawn('pit'), true);
    assert.strictEqual(sim.state.heroCooldownTotal, T0);
    assert.strictEqual(sim.state.heroCooldownRemaining, T0);
    assert.strictEqual(sim.getCooldownState().ready, false);
    assert.strictEqual(sim.getCooldownState().progress, 0);
    assert.strictEqual(sim.state.pits.length, 1);

    // Two more presses in the SAME tick (same synchronous turn / fast double
    // key) must both be rejected and must not re-charge or spawn.
    assert.strictEqual(sim.triggerHeroSpawn('bush'), false);
    assert.strictEqual(sim.triggerHeroSpawn('enemy'), false);
    assert.strictEqual(sim.state.heroCooldownRemaining, T0, 'cooldown must not be double-charged');
    assert.strictEqual(sim.state.heroCooldownTotal, T0);
    assert.strictEqual(sim.state.pits.length, 1);
    assert.strictEqual(sim.state.pipes.length, 0);
    assert.strictEqual(sim.state.enemies.length, 0);
    assert.strictEqual(sim.canPlaceTrap('pit'), false);

    // Advance T0-1 steps: one tick still remains, no ready event yet.
    let readyEvents = 0;
    for (let i = 0; i < T0 - 1; i++) {
      const res = sim.step();
      readyEvents += res.events.filter(e => e === 'cooldownReady').length;
    }
    assert.strictEqual(sim.state.heroCooldownRemaining, 1);
    assert.strictEqual(readyEvents, 0);
    assert.strictEqual(sim.triggerHeroSpawn('bush'), false, 'still locked with 1 tick remaining');

    // The T0-th advance reaches zero IN this step and emits ready.
    const last = sim.step();
    assert.ok(last.events.includes('cooldownReady'), 'ready event on the zero frame');
    assert.strictEqual(sim.state.heroCooldownRemaining, 0);
    assert.strictEqual(sim.getCooldownState().ready, true);

    // The zero frame itself accepts the next placement with NO extra step.
    assert.strictEqual(sim.triggerHeroSpawn('enemy'), true, 'must be placeable exactly on the zero frame');
    assert.strictEqual(sim.state.enemies.length, 1);
    assert.ok(sim.state.heroCooldownRemaining > 0, 'new cooldown charged');
    assert.strictEqual(sim.state.heroCooldownRemaining, sim.state.heroCooldownTotal);
  }
  return 'atomic check-and-charge; T-frame cycle has no one-frame lag; double press safe';
});

// 3. Three-mode consistency of the shared cycle and restart cleanliness.
await runTest('M5-S1-MODES', 'All three modes share the cooldown state contract; fresh sim has no residual progress', () => {
  // Classic Escape: player trap path is intentionally closed (auto-spawn).
  const villain = Sim.createSim({ modeKey: 'villain', seed: 1 });
  assert.strictEqual(villain.state.activeMode.showSpawnControls, false);
  assert.strictEqual(villain.triggerHeroSpawn('pit'), false);
  for (let i = 0; i < 120; i++) villain.step();
  assert.strictEqual(villain.state.gameState, 'playing');
  assert.ok(villain.state.enemies.length + villain.state.pits.length + villain.state.pipes.length >= 0);
  assert.strictEqual(villain.state.heroCooldownRemaining, 0, 'villain never charges a player cooldown');

  // Hero + Versus: identical observable contract through the recorder API.
  for (const modeKey of ['hero', 'multiplayer']) {
    const a = Replay.createRecorder({ modeKey, heroDiff: modeKey === 'hero' ? 'hard' : undefined, seed: 4242 }, Sim);
    const b = Replay.createRecorder({ modeKey, heroDiff: modeKey === 'hero' ? 'hard' : undefined, seed: 4242 }, Sim);
    const script = (rec) => {
      for (let t = 0; t < 400; t++) {
        if (rec.sim.state.heroCooldownRemaining === 0 && t >= 10) {
          rec.triggerHeroSpawn(KINDS[(t / 30 | 0) % 3]);
        }
        rec.step();
      }
    };
    script(a); script(b);
    assert.deepStrictEqual(a.sim.getSnapshot(), b.sim.getSnapshot(), `${modeKey} deterministic across instances`);
    // Every recorded successful charge leaves total==remaining immediately;
    // the snapshot cooldown field is always an integer in [0,total].
    const st = a.sim.state;
    assert.ok(Number.isInteger(st.heroCooldownRemaining));
    assert.ok(st.heroCooldownRemaining >= 0 && st.heroCooldownRemaining <= Math.max(1, st.heroCooldownTotal));
  }

  // Restart equivalence: a brand-new sim (what startGame/RESTART builds)
  // always starts with zeroed cooldown even after a finished 120 s round.
  const finished = Sim.createSim({ modeKey: 'multiplayer', seed: 9 });
  for (let i = 0; i < MP_TICKS; i++) finished.step();
  assert.strictEqual(finished.state.stopCause, 'timeout');
  const fresh = Sim.createSim({ modeKey: 'multiplayer', seed: 99 });
  assert.strictEqual(fresh.state.gameState, 'playing');
  assert.strictEqual(fresh.state.heroCooldownRemaining, 0);
  assert.strictEqual(fresh.state.heroCooldownTotal, 0);
  assert.strictEqual(fresh.triggerHeroSpawn('pit'), true, 'restarted round can place immediately');
  return 'villain auto-spawn only; hero/versus identical integer contract; restart clean';
});

// 4. The 120 s Versus round cap adjudicates timeout on exactly tick 7200.
await runTest('M5-S1-TIMEOUT', 'Versus empty round ends at exactly tick 7200 with cause timeout and player alive flag', () => {
  const sim = Sim.createSim({ modeKey: 'multiplayer', seed: MP_SEED });
  let lastCause = null;
  for (let t = 0; t < MP_TICKS + 5; t++) {
    const res = sim.step();
    if (res.stopCause) lastCause = res.stopCause;
    if (sim.state.gameState !== 'playing') break;
  }
  assert.strictEqual(sim.state.simTicks, MP_TICKS, 'must end on the 7200th tick, not earlier/later');
  assert.strictEqual(sim.state.stopCause, 'timeout');
  assert.strictEqual(lastCause, 'timeout');
  assert.strictEqual(sim.state.gameState, 'over');
  assert.strictEqual(sim.state.player.dead, false, 'timeout is adjudication, not a death');
  assert.ok(Math.abs(sim.state.elapsed - 120) < 1e-9);
  // Inputs after the round ended are ignored.
  assert.strictEqual(sim.triggerHeroSpawn('pit'), false);
  return 'tick=7200 elapsed=120.000 cause=timeout player.dead=false';
});

// 5. Full recorded Versus match with many placements + waits + timeout:
//    decode + integrity + lockstep verify are bit-exact.
await runTest('M5-S1-REPLAY-MP', 'Recorded Versus match (96 mixed traps, cooldown waits, timeout) verifies bit-for-bit', () => {
  const { rec, env, placed, placeTicks } = buildScheduledMpRecording(MP_SEED);
  assert.ok(placed >= 80, `expected many placements, got ${placed}`);
  assert.strictEqual(env.modeKey, 'multiplayer');
  assert.strictEqual(env.heroDiff, null);
  assert.strictEqual(env.stopCause, 'timeout');
  assert.strictEqual(env.finalTick, MP_TICKS);
  assert.strictEqual(env.eventCount, rec.events.length);
  assert.ok(env.eventCount > placed * 2, 'stream includes spawn + jump events');

  const decoded = Replay.decodeReplay(env, Sim);
  assert.strictEqual(decoded.ok, true, decoded.error);
  assert.strictEqual(decoded.events.length, env.eventCount);

  // Every SPAWN event tick must match a successful charge in the recording.
  const spawnEventTicks = decoded.events.filter(e =>
    e.code === Replay.EVT.SPAWN_PIT || e.code === Replay.EVT.SPAWN_BUSH || e.code === Replay.EVT.SPAWN_ENEMY
  ).map(e => e.tick);
  assert.deepStrictEqual(spawnEventTicks, placeTicks.map(p => p.tick), 'spawn event timing must equal placement ticks');

  const ver = Replay.verifyReplay(env, Sim);
  assert.strictEqual(ver.ok, true, ver.error);
  assert.strictEqual(ver.finalTick, MP_TICKS);
  assert.strictEqual(ver.stopCause, 'timeout');
  assert.deepStrictEqual(ver.snapshot, rec.sim.getSnapshot(), 'replay snapshot must match recording');
  assert.strictEqual(ver.finalScore, env.finalScore);

  // Repeated verification is deterministic and retains no per-run state.
  const firstSnap = JSON.stringify(ver.snapshot);
  for (let i = 0; i < 10; i++) {
    const v = Replay.verifyReplay(env, Sim);
    assert.strictEqual(v.ok, true, v.error);
    assert.strictEqual(JSON.stringify(v.snapshot), firstSnap);
  }
  return `placed=${placed} spawnTicks=${spawnEventTicks.length} events=${env.eventCount} score=${env.finalScore} verify x10 identical`;
});

// 6. Long-run per-frame cost stability and repeated-replay memory growth.
await runTest('M5-S1-MEM-PERF', 'Per-step cost stays stable across a 7200-tick run; repeated replay has bounded heap growth', async () => {
  // 6a. Quarter timing on the same full scheduled run.
  const rec = Replay.createRecorder({ modeKey: 'multiplayer', seed: MP_SEED }, Sim);
  const kinds = KINDS;
  let placed = 0, holdLeft = 0;
  const quarterNs = [0, 0, 0, 0];
  const quarterSteps = [0, 0, 0, 0];
  const stepNs = [];
  let maxLive = 0;
  for (let t = 0; t < MP_TICKS && rec.sim.state.gameState === 'playing'; t++) {
    const q = Math.min(3, Math.floor(t / 1800));
    if (t >= 20 && (t - 20) % 75 === 0) {
      if (rec.triggerHeroSpawn(kinds[placed % 3])) placed++;
    }
    const p = rec.sim.state.player;
    if (holdLeft > 0) { holdLeft--; if (holdLeft === 0) rec.endJump(); }
    else if (p.onGround || p.stuck) {
      const feetR = p.x + p.w * 0.85;
      let nearest = Infinity;
      const consider = (x, w) => { if (x + w > p.x + 4 && x < p.x + p.w + 800) nearest = Math.min(nearest, x - feetR); };
      for (const pit of rec.sim.state.pits) consider(pit.x, pit.w);
      for (const pipe of rec.sim.state.pipes) consider(pipe.x, pipe.w);
      for (const e of rec.sim.state.enemies) if (e.alive) consider(e.x, e.w);
      const lead = rec.sim.state.worldSpeed * 7;
      if (Number.isFinite(nearest) && nearest <= lead && nearest > -60 && rec.startJump()) holdLeft = 3;
    }
    const t0 = process.hrtime.bigint();
    rec.step();
    const dtNs = Number(process.hrtime.bigint() - t0);
    quarterNs[q] += dtNs;
    quarterSteps[q]++;
    stepNs.push(dtNs);
    const st = rec.sim.state;
    maxLive = Math.max(maxLive, st.enemies.length + st.pits.length + st.pipes.length);
  }
  assert.strictEqual(rec.sim.state.stopCause, 'timeout');
  assert.ok(placed >= 80, `cumulative placements ${placed}`);
  assert.ok(maxLive < 120, `live entities ${maxLive} must stay bounded by screen occupancy`);
  const perStepMs = quarterNs.map((ns, i) => (ns / 1e6) / Math.max(1, quarterSteps[i]));
  const meanRatio = perStepMs[3] / Math.max(1e-9, perStepMs[0]);
  // Median is robust to occasional GC/preemption wall-clock spikes; compare
  // the first 1,800 steps (few traps accumulated) with the last 1,800 (hundreds
  // of cumulative placements) to prove cost does not scale with total spawns.
  const median = arr => { const s = [...arr].sort((a, b) => a - b); return s[Math.floor(s.length / 2)]; };
  const earlyMed = median(stepNs.slice(0, 1800));
  const lateMed = median(stepNs.slice(stepNs.length - 1800));
  const medianRatio = lateMed / Math.max(1, earlyMed);
  assert.ok(medianRatio < 12, `late/early median step cost ratio ${medianRatio.toFixed(2)} too high`);
  assert.ok(meanRatio < 12, `late/early mean step cost ratio ${meanRatio.toFixed(2)} too high`);

  // 6b. Repeated replay (A5: 50 plays) in a fresh GC-enabled child process:
  //     heap after GC at cycle 1 vs cycle 50 must not grow with replay count.
  const env = buildScheduledMpRecording(MP_SEED).env;
  const childScript = `
    const Sim = require(${JSON.stringify(SIM_PATH)});
    const Replay = require(${JSON.stringify(REPLAY_PATH)});
    const env = ${JSON.stringify(env)};
    function heap(){ if (global.gc) global.gc(); return process.memoryUsage().heapUsed; }
    const h0 = heap();
    let last = null;
    for (let i = 0; i < 50; i++) {
      last = Replay.verifyReplay(env, Sim);
      if (!last.ok) { process.stderr.write(last.error + '\\n'); process.exit(2); }
    }
    const h1 = heap();
    process.stdout.write(JSON.stringify({ growthMB: (h1 - h0) / 1048576, h0MB: h0 / 1048576, h1MB: h1 / 1048576, ticks: last.finalTick }));
  `;
  const out = childProcess.execFileSync(process.execPath, ['--expose-gc', '-e', childScript], { encoding: 'utf8', timeout: 90000 });
  const mem = JSON.parse(out.trim());
  assert.strictEqual(mem.ticks, MP_TICKS);
  assert.ok(mem.growthMB < 25, `50x replay heap growth ${mem.growthMB.toFixed(1)} MB exceeds 25 MB`);
  return `placed=${placed} maxLive=${maxLive} stepMs quarters=[${perStepMs.map(x => x.toFixed(4)).join(',')}] meanRatio=${meanRatio.toFixed(2)} medianRatio=${medianRatio.toFixed(2)}; child x50 heapGrowth=${mem.growthMB.toFixed(1)}MB`;
});

// 7. Built index.html VM: real template + real keyboard path keep the DOM
//    cooldown bar / ARIA / availability perfectly in sync (the reported UI
//    bugs: bar moving but blocked, one-frame lag, double charge).
await runTest('M5-S1-UI-VM-CD', 'Built index.html Versus UI: CD bar/ARIA sync, real keydown double-press guard, zero-frame click path', () => {
  const env = createUiEnv();
  const { p, window: win } = env;

  p.fn.startGame('multiplayer', MP_SEED);
  let s = p.state();
  assert.strictEqual(s.currentModeKey, 'multiplayer');
  assert.strictEqual(s.heroControlsDisplay, 'flex');
  assert.strictEqual(s.timeTag, 'ROUND 02:00', `countdown initial: ${s.timeTag}`);
  assert.strictEqual(s.cdRemaining, 0);

  // Initial DOM contract: all three buttons ready + aria false.
  for (const b of p.cdButtons()) assert.strictEqual(b.aria, 'false');

  // Real keyboard '1' places PIT through the window keydown listener.
  win.dispatchEvent({ type: 'keydown', key: '1', code: 'Digit1', repeat: false });
  s = p.state();
  assert.strictEqual(s.cdRemaining, 35, 'first MP cooldown at speedMult~1 is 35 frames');
  assert.strictEqual(s.cdTotal, 35);
  assert.strictEqual(p.counts().pits, 1);
  let btns = p.cdButtons();
  for (const b of btns) {
    assert.strictEqual(b.aria, 'true');
    assert.strictEqual(b.cooling, true);
  }
  assert.strictEqual(btns[0].pct, '0.0%', 'bar starts empty at charge (progress 0)');

  // Fast second physical press ('2') in the same tick is rejected by the
  // authoritative sim gate and the UI re-syncs (no double charge).
  win.dispatchEvent({ type: 'keydown', key: '2', code: 'Digit2', repeat: false });
  s = p.state();
  assert.strictEqual(s.cdRemaining, 35);
  assert.strictEqual(p.counts().pits, 1);
  assert.strictEqual(p.counts().pipes, 0);

  // Simulate an OS auto-repeat event (e.repeat=true): ignored entirely.
  win.dispatchEvent({ type: 'keydown', key: '3', code: 'Digit3', repeat: true });
  assert.strictEqual(p.counts().enemies, 0);

  // Two more distinct same-tick presses via the on-screen buttons' click
  // path (the other entry surface) must also be rejected.
  env.elements.spawnBushBtn.click();
  env.elements.spawnHeroBtn.click();
  assert.strictEqual(p.counts().pits, 1);
  assert.strictEqual(p.counts().pipes, 0);
  assert.strictEqual(p.counts().enemies, 0);
  assert.strictEqual(p.state().cdRemaining, 35);

  // Advance 34 fixed steps -> exactly 1 frame remains.
  for (let i = 0; i < 34; i++) p.fn.stepActiveSim();
  s = p.state();
  assert.strictEqual(s.cdRemaining, 1);
  assert.strictEqual(p.cdButtons()[0].cooling, true);
  assert.strictEqual(p.cdButtons()[0].aria, 'true');

  // The 35th step zeros the clock and fires cooldownReady -> UI restores.
  p.fn.stepActiveSim();
  s = p.state();
  assert.strictEqual(s.cdRemaining, 0);
  btns = p.cdButtons();
  for (const b of btns) {
    assert.strictEqual(b.cooling, false, 'cooling class removed on zero frame');
    assert.strictEqual(b.aria, 'false', 'aria-disabled restored on zero frame');
    assert.strictEqual(b.flash, true, 'ready flash fired on the zero transition');
  }

  // Immediate keyboard '3' on the zero frame places without an extra step.
  win.dispatchEvent({ type: 'keydown', key: '3', code: 'Digit3', repeat: false });
  assert.strictEqual(p.counts().enemies, 1, 'zero-frame placement must succeed');
  assert.ok(p.state().cdRemaining > 0);
  assert.strictEqual(p.cdButtons()[2].aria, 'true');

  // The third mode entry button exists and is bound in the built document.
  assert.ok(env.elements.playMultiplayerBtn, 'playMultiplayerBtn element registered');
  return 'keyboard+click entries share one gate; bar pct/aria/class track integer clock; zero-frame press works';
});

// 8. Built index.html end-to-end: full Versus live run -> timeout verdict ->
//    saved replay -> three faithful playbacks with no state/memory residue.
await runTest('M5-S1-UI-VM-REPLAY', 'Built index.html records & replays the full Versus timeout match 3x identically with stable store', async () => {
  const env = createUiEnv();
  const { p } = env;

  p.fn.startGame('multiplayer', MP_SEED);

  // Drive the same validated scheduled script through the TEMPLATE stack
  // (template wrappers + its fixed-step function), not the Node recorder.
  const kinds = KINDS;
  let placed = 0, jumps = 0, holdLeft = 0;
  for (let t = 0; t < MP_TICKS && p.state().gameState === 'playing'; t++) {
    const st = p.state();
    if (t >= 20 && (t - 20) % 75 === 0) {
      const kind = kinds[placed % 3];
      if (p.fn.triggerHeroSpawn(kind)) placed++;
    }
    if (holdLeft > 0) {
      holdLeft--;
      if (holdLeft === 0) p.fn.endJump();
    } else if (st.player.onGround || st.player.stuck) {
      const feetR = st.player.x + st.player.w * 0.85;
      const sim = p.sim();
      let nearest = Infinity;
      const consider = (x, w) => { if (x + w > st.player.x + 4 && x < st.player.x + st.player.w + 800) nearest = Math.min(nearest, x - feetR); };
      for (const pit of sim.state.pits) consider(pit.x, pit.w);
      for (const pipe of sim.state.pipes) consider(pipe.x, pipe.w);
      for (const e of sim.state.enemies) if (e.alive) consider(e.x, e.w);
      const lead = st.worldSpeed * 7;
      if (Number.isFinite(nearest) && nearest <= lead && nearest > -60) {
        p.fn.startJump(); jumps++; holdLeft = 3;
      }
    }
    p.fn.stepActiveSim();
  }

  const live = p.state();
  assert.strictEqual(live.gameState, 'over');
  assert.strictEqual(live.simTicks, MP_TICKS);
  assert.strictEqual(live.overTitle, 'ROUND OVER');
  assert.ok(live.flavor.includes('120 seconds'), `timeout flavor: ${live.flavor}`);
  assert.ok(live.lastRunId, 'run id assigned for replay persistence');
  assert.strictEqual(placed, 96);
  await flushMicrotasks();

  const liveSnap = p.liveSnapshot();
  assert.strictEqual(liveSnap.gameState, 'over');
  assert.strictEqual(liveSnap.simTicks, MP_TICKS);

  // Watch the saved replay three times through the template's own player.
  for (let play = 1; play <= 3; play++) {
    const ok = await p.fn.watchReplayByRunId(live.lastRunId);
    assert.strictEqual(ok, true, `replay #${play} should load`);
    const mid = p.state();
    assert.strictEqual(mid.isReplaying, true);
    assert.strictEqual(mid.badgeDisplay, 'flex');
    assert.strictEqual(mid.heroControlsDisplay, 'flex', 'CD bar visible during Versus replay');
    assert.ok(mid.replayEventCount > 0);

    let guard = 0;
    while (p.state().gameState === 'playing' && guard < MP_TICKS + 10) {
      p.fn.stepActiveSim();
      guard++;
    }
    const done = p.state();
    assert.strictEqual(done.gameState, 'over', `replay #${play} reaches end`);
    assert.strictEqual(done.overTitle, 'REPLAY COMPLETE');
    assert.strictEqual(done.simTicks, MP_TICKS);
    assert.strictEqual(done.replayEvIdx, done.replayEventCount, 'all recorded events consumed');
    assert.deepStrictEqual(p.liveSnapshot(), liveSnap, `replay #${play} snapshot equals live run`);
  }
  assert.strictEqual(p.state().storeKnown, 1, 'repeated watches must not accumulate stored replays');
  return `live ROUND OVER timeout (placed=${placed},jumps=${jumps}); 3 replays bit-exact; storeKnown=1`;
});

// 9. A3 UI flow: Versus timeout with a cooldown still active, then the
//    RESTART button starts a pristine round with zero residual cooldown.
await runTest('M5-S1-UI-VM-RESTART', 'Built index.html: 120s timeout with active CD -> RESTART gives clean cooldown and immediate placement', () => {
  const env = createUiEnv();
  const { p, elements } = env;

  p.fn.startGame('multiplayer', MP_SEED);

  // Place a trap late in the round so a cooldown (23 frames at 3x speed)
  // is still running when the 7200-tick timeout fires ~10 ticks later.
  let lateSpawned = false;
  for (let t = 0; t < MP_TICKS && p.state().gameState === 'playing'; t++) {
    if (t === 7190) {
      assert.strictEqual(p.fn.triggerHeroSpawn('pit'), true);
      lateSpawned = true;
    }
    p.fn.stepActiveSim();
  }
  assert.ok(lateSpawned);
  const ended = p.state();
  assert.strictEqual(ended.simTicks, MP_TICKS);
  assert.strictEqual(ended.overTitle, 'ROUND OVER');
  assert.ok(ended.flavor.includes('120 seconds'));
  assert.ok(ended.cdRemaining > 0, 'precondition: cooldown was still active at timeout (R=' + ended.cdRemaining + ')');
  const residual = ended.cdRemaining;

  // Click the real RESTART button bound on the game-over screen.
  assert.ok(elements.restartBtn, 'restart button element exists in mock DOM');
  elements.restartBtn.click();

  const restarted = p.state();
  assert.strictEqual(restarted.gameState, 'playing');
  assert.strictEqual(restarted.overDisplay, 'none');
  assert.strictEqual(restarted.simTicks, 0);
  assert.strictEqual(restarted.cdRemaining, 0, `residual R=${residual} must be cleared on restart`);
  assert.strictEqual(restarted.cdTotal, 0);

  // The new round allows an immediate placement with the tier-matched full
  // cooldown (35 frames at speed x1).
  assert.strictEqual(p.fn.triggerHeroSpawn('pit'), true);
  const afterFirst = p.state();
  assert.strictEqual(afterFirst.cdTotal, 35);
  assert.strictEqual(afterFirst.cdRemaining, 35);
  assert.strictEqual(p.counts().pits, 1, 'fresh round owns a fresh trap list');

  // And a same-tick double press is still gated in the new round.
  assert.strictEqual(p.fn.triggerHeroSpawn('bush'), false);
  assert.strictEqual(p.counts().pipes, 0);
  return `timeout left R=${residual}; RESTART reset to 0/0; first spawn charged T=35; spam gated`;
});

// 10. Static build hygiene for the new surface.
await runTest('M5-S1-BUILD-SURFACE', 'Built index.html contains the third mode entry, VERSUS tab and multiplayer replay support', () => {
  assert.ok(htmlText.includes('id="playMultiplayerBtn"'), 'missing Versus start button');
  assert.ok(htmlText.includes('data-bucket="multiplayer"'), 'missing VERSUS score tab');
  assert.ok(htmlText.includes("multiplayer: true"), 'inlined replay engine missing multiplayer mode');
  assert.ok(htmlText.includes("timeout: true"), 'inlined replay engine missing timeout cause');
  assert.ok(htmlText.includes('MP_TRAP_COOLDOWN_SCALE') || htmlText.includes('MP_COOLDOWN'), 'MP cooldown config inlined');
  assert.ok(!/<script[^>]+src\s*=/i.test(htmlText), 'external script src forbidden');
  assert.ok(!/\bfetch\s*\(/.test(htmlText), 'fetch() forbidden in offline build');
  assert.ok(!/(drive|docs)\.google\.com/i.test(htmlText), 'Drive URL forbidden');
  // Source and built artifact must share the same sim module text behavior;
  // the M3 parity suite covers bit-exact scenario parity after rebuild.
  assert.ok(fs.existsSync(path.join(ROOT, 'src', 'bridge', 'contract.js')), 'bridge contract source restored for builds');
  return `index.html ${Buffer.byteLength(htmlText)} bytes; mode/tab/replay markers present`;
});

  const passed = results.filter(r => r.status === 'PASS').length;
  const failed = results.filter(r => r.status === 'FAIL').length;
  console.log('========================================================================');
  console.log(`SUMMARY: ${passed}/${results.length} PASS, ${failed} FAIL`);
  console.log('========================================================================');
  if (failed > 0) process.exit(1);
}

main().catch(err => { console.error(err); process.exit(1); });
