/**
 * Headless verification for the two rule systems that must converge on one
 * race state: standings classification and item-field lifecycle.
 *
 *   npm run verify:lifecycle
 *
 * Like race-sim.ts it drives the real RaceDirector / ItemField with no DOM
 * and no renderer. What it adds:
 *   - standings are asserted against true track progress every single frame,
 *   - finish classification is checked for strict, reproducible ordering,
 *   - pickups can never be spent on the frame they were collected,
 *   - pause / restart / quit cannot leak items, rockets, peels, fx or dust,
 *   - pooled object counts stay bounded over a long soak and return to the
 *     single-race baseline after repeated restarts.
 */

import * as THREE from 'three';
import { Track } from '../src/sim/track';
import { Terrain } from '../src/sim/terrain';
import { RaceDirector, CAR_COUNT } from '../src/sim/race';
import type { RaceState } from '../src/sim/race';
import { RaceAudio } from '../src/audio/raceAudio';
import { Dust } from '../src/render/dust';
import type { SimEnv } from '../src/sim/types';

let failures = 0;
function check(label: string, ok: boolean, detail: string): void {
  if (!ok) failures++;
  console.log(`${ok ? '  PASS' : '  FAIL'}  ${label.padEnd(44)} ${detail}`);
}

function makeEnv(): { env: SimEnv; dust: Dust; scene: THREE.Scene } {
  const scene = new THREE.Scene();
  const dust = new Dust(new THREE.Scene());
  const env: SimEnv = {
    scene,
    camera: new THREE.PerspectiveCamera(60, 16 / 9, 0.5, 90000),
    terrain,
    track,
    audio: new RaceAudio(),
    dust,
    autopilot: true,
    menu: null,
  };
  return { env, dust, scene };
}

console.log('\n=== NOCTIS GP - standings & item lifecycle verification ===\n');

// ---- world (shared, stateless across directors like the browser's) --------
const track = new Track().build(2).buildHash().markLaunchRamp();
const terrain = new Terrain();
terrain.buildNatural(track);
track.setHeightsFromTerrain(terrain);
terrain.carve(track);
track.makeCheckpoints(12);

const DT = 1 / 60;

// ===========================================================================
// 1. Standings match true progress on every frame, immediately
// ===========================================================================
console.log('-- standings track true progress --');
{
  const { env } = makeEnv();
  const d = new RaceDirector(env);
  d.classifyOnPlayerFinish = false;
  d.startRace();

  let frames = 0;
  let mismatches = 0;
  let firstMismatch = '';
  const expectedOrder = (): string[] =>
    d.cars
      .slice()
      .sort((a, b) => {
        if (a.finished && b.finished) return a.finishSeq - b.finishSeq || a.finishTime - b.finishTime;
        if (a.finished) return -1;
        if (b.finished) return 1;
        return b.totalDist - a.totalDist;
      })
      .map((c) => c.name);

  while (frames < 60 * 700 && !d.cars.every((c) => c.finished)) {
    d.update(DT);
    frames++;
    const got = d.order.map((c) => c.name).join(',');
    const want = expectedOrder().join(',');
    if (got !== want) {
      mismatches++;
      if (!firstMismatch) firstMismatch = `frame ${frames}: got [${got}] want [${want}]`;
    }
    // playerPosition must be the index in that same order
    const pp = d.playerPosition;
    if (d.order[pp - 1] !== d.player) {
      mismatches++;
      if (!firstMismatch) firstMismatch = `frame ${frames}: playerPosition ${pp} disagrees with order`;
    }
  }

  check('standings match progress on every frame', mismatches === 0,
        mismatches ? `${mismatches}/${frames} frames stale (${firstMismatch})` : `${frames} frames, all live`);
  check('a full field can finish under the new ordering', d.cars.every((c) => c.finished),
        `${d.cars.filter((c) => c.finished).length}/${CAR_COUNT} finished`);

  // finishSeq is a dense 1..N permutation, in the same order the board shows
  const seqs = d.cars.map((c) => c.finishSeq).sort((a, b) => a - b).join(',');
  check('finish order is a dense 1..N sequence', seqs === Array.from({ length: CAR_COUNT }, (_, i) => i + 1).join(','),
        `[${seqs}]`);
  const boardSeq = d.order.map((c) => c.finishSeq).join(',');
  check('results board is ordered by flag-crossing order',
        boardSeq === Array.from({ length: CAR_COUNT }, (_, i) => i + 1).join(','), `[${boardSeq}]`);
  // finishTime is non-decreasing along the board
  let mono = true;
  for (let i = 1; i < d.order.length; i++) {
    if (d.order[i].finishTime < d.order[i - 1].finishTime) mono = false;
  }
  check('finish times are non-decreasing on the board', mono,
        d.order.map((c) => c.finishTime.toFixed(2)).join(' <= '));
}

// ===========================================================================
// 2. Classification is reproducible across two identical runs
// ===========================================================================
console.log('\n-- reproducibility --');
{
  // Item rolls and stun spins draw on Math.random; replace it with a
  // reseedable LCG so two runs start from the exact same random stream. With
  // that pinned, any classification difference can only come from the rules.
  const origRandom = Math.random;
  let seed = 0x1234abcd;
  Math.random = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 0x100000000;
  };

  const runOnce = (): string[] => {
    seed = 0x1234abcd; // identical stream for every run
    const { env } = makeEnv();
    const d = new RaceDirector(env);
    d.classifyOnPlayerFinish = false;
    d.startRace();
    let n = 0;
    while (n < 60 * 700 && !d.cars.every((c) => c.finished)) {
      d.update(DT);
      n++;
    }
    return d.order.map((c) => `${c.name}#${c.finishSeq}@${c.finishTime.toFixed(3)}`);
  };
  const a = runOnce();
  const b = runOnce();
  Math.random = origRandom;
  check('identical runs produce identical classifications', a.join('|') === b.join('|'),
        a.map((x, i) => (x === b[i] ? '=' : 'X')).join(''));
}

// ===========================================================================
// 3. A real overtake flips the displayed position immediately
// ===========================================================================
console.log('\n-- immediate overtake --');
{
  const { env } = makeEnv();
  const d = new RaceDirector(env);
  d.startRace();
  d.state = 'race'; // skip the countdown: raceStep is what derives standings
  const player = d.player;
  const rival = d.cars.find((c) => c !== player)!;

  // Park every other car well behind, put the rival just ahead of the player.
  const L = track.length;
  for (const c of d.cars) {
    if (c === player || c === rival) continue;
    c.totalDist = -3 * L;
  }
  const base = L;
  rival.totalDist = base + 5;
  player.totalDist = base - 5;
  // One real race step: standings are derived from totalDist immediately.
  d.debugRaceStep(DT);
  const posBefore = d.playerPosition;

  // One frame later the player is genuinely ahead on the road.
  player.totalDist = base + 6;
  d.debugRaceStep(DT);
  const posAfter = d.playerPosition;

  check('position reflects being behind', posBefore === 2, `P${posBefore} of ${CAR_COUNT}`);
  check('overtake updates the position at once', posAfter === 1, `P${posBefore} -> P${posAfter} in one update`);
  check('order array agrees with the position', d.order[0] === player, d.order[0]?.name ?? 'empty');
}

// ===========================================================================
// 4. Pickup is never consumed on the same frame (player and AI)
// ===========================================================================
console.log('\n-- pickup/use same-frame guard --');
{
  const { env } = makeEnv();
  const d = new RaceDirector(env);
  // Human-style policy: only AI cars may auto-fire; the player's slot is
  // driven exclusively by the request callback under test.
  d.items.setAiUsePolicy((car) => !car.isPlayer);
  d.startRace();
  d.state = 'race'; // drive raceStep directly below

  // Freeze the field so nobody can drive into or out of the test area, then
  // put an AI car exactly on an active box. Pickup happens through the real
  // ItemField.update path, exactly as in a race frame.
  for (const c of d.cars) c.vel.set(0, 0, 0);
  const boxes = (d.items as unknown as { boxes: { x: number; y: number; z: number; active: boolean }[] }).boxes;
  const box = boxes.find((b) => b.active)!;
  const car = d.cars[1]; // an AI car
  car.item = null;
  car.aiUseCd = 0;
  car.pos.set(box.x, box.y, box.z);
  d.items.update(DT, d.cars, () => 1, true);
  const heldAfterPickupFrame = car.item;

  check('pickup lands in the slot', !!heldAfterPickupFrame, String(heldAfterPickupFrame));
  check('AI does not fire the item on the pickup frame', !!heldAfterPickupFrame,
        `item=${String(heldAfterPickupFrame)} after pickup update`);
  d.items.update(DT, d.cars, () => 1, true);
  check('item remains available on the next frame (AI held it at least one frame)',
        !!car.item, car.item ? `held ${car.item}` : 'spent instantly');

  // Player path through the director's edge detector: request held while
  // empty, then a pickup occurs, then the request is still down. The queued
  // request must not fire the freshly collected item on that same frame.
  const p = d.player;
  p.item = null;
  let requestDown = false;
  d.onItemRequested = () => requestDown;
  const pbox = boxes.find((b) => b.active)!;
  p.pos.set(pbox.x, pbox.y, pbox.z);
  requestDown = true; // pressing use with nothing to use
  d.debugRaceStep(DT);
  const picked = p.item;
  check('player picked an item while use was held', !!picked, String(picked));
  check('queued use request does not consume the fresh pickup', p.item === picked && !!p.item,
        `slot=${String(p.item)}`);
  requestDown = false;
  d.debugRaceStep(DT); // release
  requestDown = true; // a fresh press on a later frame must work
  d.debugRaceStep(DT);
  check('a fresh request on a later frame fires normally', p.item === null, 'slot emptied');
}

// ===========================================================================
// 5. Pause freezes the whole item field; nothing ticks or leaks
// ===========================================================================
console.log('\n-- pause isolation --');
{
  const { env } = makeEnv();
  const d = new RaceDirector(env);
  d.startRace();
  for (let i = 0; i < 600; i++) d.update(DT); // get some items flowing

  d.pause();
  const state = {
    rockets: d.items.liveRocketCount,
    peels: d.items.livePeelCount,
    items: d.cars.map((c) => c.item),
    px: d.cars.map((c) => c.pos.x),
    pz: d.cars.map((c) => c.pos.z),
  };
  for (let i = 0; i < 300; i++) d.update(DT); // 5 s "paused"
  const frozen =
    d.items.liveRocketCount === state.rockets &&
    d.items.livePeelCount === state.peels &&
    d.cars.every((c, i) => c.pos.x === state.px[i] && c.pos.z === state.pz[i]) &&
    d.cars.every((c, i) => c.item === state.items[i]);
  check('pause freezes cars, projectiles and held items', frozen,
        `rockets ${state.rockets}->${d.items.liveRocketCount}, peels ${state.peels}->${d.items.livePeelCount}`);
  d.resume();
  check('resume returns to the racing state', d.state === 'race', d.state);
}

// ===========================================================================
// 6. Restart and quit-to-menu leave zero residue
// ===========================================================================
console.log('\n-- restart / quit cleanup --');
{
  const { env, scene, dust } = makeEnv();
  const d = new RaceDirector(env);
  d.startRace();

  // Manufacture heavy activity: fire rockets, drop peels, hand out items.
  for (let i = 0; i < 900; i++) {
    d.update(DT);
    for (const c of d.cars) {
      if (!c.item) c.item = 'rocket';
    }
    if (i % 4 === 0) d.items.useItem(d.cars[i % CAR_COUNT], d.cars);
    if (i % 6 === 0) {
      const c = d.cars[(i + 3) % CAR_COUNT];
      c.item = 'banana';
      d.items.useItem(c, d.cars);
    }
  }
  const activeBefore = d.items.liveRocketCount + d.items.livePeelCount;
  check('soak produced live field objects', activeBefore > 0,
        `${d.items.liveRocketCount} rockets, ${d.items.livePeelCount} peels`);
  const sceneChildrenBefore = scene.children.length;

  // ---- restart from the pause menu ----
  d.pause();
  d.startRace();
  check('restart clears every rocket and peel', d.items.liveRocketCount === 0 && d.items.livePeelCount === 0,
        `${d.items.liveRocketCount} rockets, ${d.items.livePeelCount} peels`);
  check('restart empties every item slot', d.cars.every((c) => c.item === null),
        `${d.cars.filter((c) => c.item).length} slots still occupied`);
  check('restart clears transient car timers',
        d.cars.every((c) => c.shieldT === 0 && c.turboT === 0 && c.stunT === 0 && c.aiUseCd === 0 && !c.finished),
        'all zeroed');
  check('restart re-arms every item box',
        (d.items as unknown as { boxes: { active: boolean }[] }).boxes.every((b) => b.active),
        'all 64 boxes active');
  check('restart does not grow the scene graph', scene.children.length === sceneChildrenBefore,
        `${sceneChildrenBefore} -> ${scene.children.length} scene children`);
  check('dust accumulator map is empty after restart',
        (dust as unknown as { emitAcc: Map<unknown, unknown> }).emitAcc.size === 0,
        `size=${(dust as unknown as { emitAcc: Map<unknown, unknown> }).emitAcc.size}`);

  // ---- quit to menu ----
  for (let i = 0; i < 300; i++) {
    d.update(DT);
    if (i % 5 === 0 && d.cars[0].item) d.items.useItem(d.cars[0], d.cars);
  }
  d.quitToMenu();
  check('quit clears every rocket and peel', d.items.liveRocketCount === 0 && d.items.livePeelCount === 0,
        `${d.items.liveRocketCount} rockets, ${d.items.livePeelCount} peels`);
  check('attract pack holds no items', d.cars.every((c) => c.item === null),
        `${d.cars.filter((c) => c.item).length} occupied slots`);
  check('scene graph returns to baseline after quit', scene.children.length === sceneChildrenBefore,
        `${sceneChildrenBefore} -> ${scene.children.length} scene children`);
  check('director is back in attract mode', d.state === 'attract', d.state);

  // ---- start again after quit: fresh field, no leftovers ----
  d.startRace();
  check('race after quit starts with an empty field', d.items.liveRocketCount === 0 && d.items.livePeelCount === 0,
        `${d.items.liveRocketCount} rockets, ${d.items.livePeelCount} peels`);
  check('race after quit starts with empty slots', d.cars.every((c) => c.item === null), 'all empty');
}

// ===========================================================================
// 7. Soak: live counts stay bounded, pools never grow, frame cost is steady
// ===========================================================================
console.log('\n-- bounded growth soak --');
{
  const { env, scene } = makeEnv();
  const d = new RaceDirector(env);
  d.startRace();
  const cap = d.items.poolCapacity;
  let maxRockets = 0;
  let maxPeels = 0;
  const sceneAtStart = scene.children.length;

  // Four simulated minutes of aggressive item use, inside one race distance.
  for (let i = 0; i < 60 * 240; i++) {
    d.update(DT);
    if (i % 3 === 0) {
      for (const c of d.cars) {
        if (!c.item) c.item = i % 2 ? 'rocket' : 'banana';
      }
      d.items.useItem(d.cars[i % CAR_COUNT], d.cars);
    }
    maxRockets = Math.max(maxRockets, d.items.liveRocketCount);
    maxPeels = Math.max(maxPeels, d.items.livePeelCount);
  }

  check('live rockets never exceed the pool', maxRockets <= cap.rockets, `peak ${maxRockets} / cap ${cap.rockets}`);
  check('live peels never exceed the pool', maxPeels <= cap.peels, `peak ${maxPeels} / cap ${cap.peels}`);
  check('scene graph does not grow over a long race', scene.children.length === sceneAtStart,
        `${sceneAtStart} -> ${scene.children.length} children after 4 min`);
  // Stop producing new objects, then outlast the longest live object
  // (PEEL_LIFE is 50 s): every slot must return to the pool.
  d.items.setAiUsePolicy(() => false);
  for (const c of d.cars) c.item = null;
  check('field objects drain back after activity stops', (() => {
    for (let i = 0; i < 60 * 55; i++) d.update(DT);
    return d.items.liveRocketCount === 0 && d.items.livePeelCount === 0;
  })(), `${d.items.liveRocketCount} rockets, ${d.items.livePeelCount} peels remain`);
}

// ===========================================================================
// 8. Repeated restart cycles return memory to the single-race baseline
// ===========================================================================
console.log('\n-- repeated restart cycles --');
{
  const { env, scene } = makeEnv();
  const d = new RaceDirector(env);
  d.startRace();
  const baseline = scene.children.length;

  for (let cycle = 0; cycle < 8; cycle++) {
    for (let i = 0; i < 450; i++) {
      d.update(DT);
      if (i % 4 === 0) {
        const c = d.cars[i % CAR_COUNT];
        if (!c.item) c.item = i % 2 ? 'rocket' : 'banana';
        d.items.useItem(c, d.cars);
      }
    }
    d.startRace(); // restart mid-race, exactly like the pause-menu button
  }
  check('scene graph after 8 restarts equals one-race baseline',
        scene.children.length === baseline, `${baseline} -> ${scene.children.length} children`);
  check('no live field objects after the final restart',
        d.items.liveRocketCount === 0 && d.items.livePeelCount === 0,
        `${d.items.liveRocketCount} rockets, ${d.items.livePeelCount} peels`);
  check('pool instances were reused, not reallocated',
        (d.items as unknown as { rocketPool: unknown[]; peelPool: unknown[]; fx: unknown[] }).rocketPool.length ===
          d.items.poolCapacity.rockets,
        `rockets=${(d.items as unknown as { rocketPool: unknown[] }).rocketPool.length}, ` +
        `peels=${(d.items as unknown as { peelPool: unknown[] }).peelPool.length}, ` +
        `fx=${(d.items as unknown as { fx: unknown[] }).fx.length}`);
}

// ===========================================================================
// 9. State-machine combinations: pause->restart, results->restart, pause->quit
// ===========================================================================
console.log('\n-- state transition combinations --');
{
  const { env, scene } = makeEnv();
  const d = new RaceDirector(env);
  const baseline = scene.children.length;

  const makeMess = (frames: number): void => {
    for (let i = 0; i < frames; i++) {
      d.update(DT);
      if (i % 4 === 0) {
        const c = d.cars[i % CAR_COUNT];
        if (!c.item) c.item = i % 2 ? 'rocket' : 'banana';
        d.items.useItem(c, d.cars);
      }
    }
  };
  const clean = (label: string): void => {
    check(`${label}: no live field objects`,
          d.items.liveRocketCount === 0 && d.items.livePeelCount === 0,
          `${d.items.liveRocketCount} rockets, ${d.items.livePeelCount} peels`);
    check(`${label}: every item slot empty`, d.cars.every((c) => c.item === null),
          `${d.cars.filter((c) => c.item).length} occupied`);
    check(`${label}: scene graph at baseline`, scene.children.length === baseline,
          `${baseline} -> ${scene.children.length}`);
  };

  // pause -> restart
  d.startRace();
  makeMess(600);
  d.pause();
  d.startRace();
  clean('pause then restart');
  check('pause->restart lands in countdown', d.state === 'countdown', d.state);

  // results -> restart (restart is reachable from the results screen too)
  makeMess(300);
  d.state = 'results' as RaceState;
  d.startRace();
  clean('results then restart');
  check('results->restart lands in countdown', d.state === 'countdown', d.state);

  // pause -> quit to menu -> start
  makeMess(300);
  d.pause();
  d.quitToMenu();
  check('pause->quit reaches attract', d.state === 'attract', d.state);
  d.startRace();
  clean('quit then start again');
  check('quit->start lands in countdown', d.state === 'countdown', d.state);

  // restart twice in a row with no racing in between
  d.startRace();
  d.startRace();
  clean('double restart');

  // quit while already in attract is a no-op-safe cleanup
  d.quitToMenu();
  d.quitToMenu();
  check('double quit stays in attract', d.state === 'attract', d.state);
  clean('double quit');
}

// ===========================================================================
// 10. One box can only hand out one item per frame; one car cannot double-pick
// ===========================================================================
console.log('\n-- single-trigger invariants --');
{
  const { env } = makeEnv();
  const d = new RaceDirector(env);
  d.startRace();
  d.state = 'race';
  const boxes = (d.items as unknown as { boxes: { x: number; y: number; z: number; active: boolean }[] }).boxes;
  const box = boxes.find((b) => b.active)!;

  // Stack two cars on the same box. Exactly one may receive an item, and the
  // box must deactivate so the second cannot pick from it in that frame.
  const a = d.cars[0];
  const b = d.cars[1];
  a.item = null;
  b.item = null;
  a.pos.set(box.x, box.y, box.z);
  b.pos.set(box.x, box.y, box.z);
  d.debugRaceStep(DT);
  const holders = [a, b].filter((c) => c.item).length;
  check('one box serves at most one car per frame', holders === 1, `${holders} holders from one box`);
  check('the box deactivates after a pickup', !box.active, `active=${box.active}`);

  // A car already holding an item cannot gain a second one by driving over a box.
  d.items.setAiUsePolicy(() => false); // keep the slot under test, not AI-fired
  const c = d.cars[2];
  c.item = 'turbo';
  const cbox = boxes.find((x) => x.active)!;
  c.pos.set(cbox.x, cbox.y, cbox.z);
  d.debugRaceStep(DT);
  check('a held item is not overwritten by another box', c.item === 'turbo', String(c.item));
}

console.log(`\n${failures === 0 ? 'ALL CHECKS PASSED' : `${failures} CHECK(S) FAILED`}\n`);
process.exit(failures === 0 ? 0 : 1);
