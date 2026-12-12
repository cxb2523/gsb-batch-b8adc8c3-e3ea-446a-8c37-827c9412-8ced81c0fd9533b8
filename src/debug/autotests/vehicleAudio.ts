import type { Game } from '../../core/Game';
import type { AudioSystem } from '../../systems/audio';
import { AudioConfig } from '../../systems/audio/config';
import { assert, Suite, wait, waitFor, waitFrames } from './util';

type VehicleLoops = Record<'engine' | 'skid' | 'fire' | 'siren' | 'total', number>;
type VoiceStats = ReturnType<AudioSystem['voiceStats']>;

/** Headless runs render at ~10 fps and the enter timer is fixed-step: allow generous wall time. */
const MOUNT_TIMEOUT = 15000;
const ALIVE_TIMEOUT = 15000;

/**
 * Vehicle-audio lifecycle acceptance: every vehicle sound follows its vehicle's
 * lifecycle (mount starts it, exit/wreck/despawn stops it), siren state resets on
 * exit, voice-pool theft heals on the next frame, and active loops never grow with
 * the number of enter/exit cycles.
 * Run: npm run smoke -- --systems=world,player,camera,audio,vehicles --name=vehicle-audio --autotest=vehicle-audio
 */
export default async function vehicleAudio(game: Game): Promise<void> {
  const suite = new Suite('vehicle-audio', game);
  const errorsAtStart = game.debug.errorCount;
  const run = (path: string, ...args: unknown[]): unknown => game.debug.run(path, ...args);
  const loops = (): VehicleLoops => run('vehicles.audioLoops') as VehicleLoops;
  const voices = (): VoiceStats => run('audio.voices') as VoiceStats;
  const player = game.player;
  const V = AudioConfig.voices;

  const mount = async (label: string): Promise<void> => {
    await waitFor(() => player.isAlive, ALIVE_TIMEOUT, `alive to ${label}`);
    run('vehicles.enterNearest');
    await waitFor(() => player.isMounted, MOUNT_TIMEOUT, label);
  };
  const dismount = async (label: string): Promise<void> => {
    run('vehicles.exit');
    await waitFor(() => !player.isMounted, MOUNT_TIMEOUT, label);
  };
  const clearCars = async (): Promise<void> => {
    run('vehicles.despawnAll');
    await waitFor(() => loops().total === 0, 5000, 'loops to clear after despawn');
  };

  await suite.check('systems-loaded', () => {
    for (const id of ['world', 'player', 'camera', 'audio', 'vehicles']) assert(game.systems.has(id), `system ${id} missing`);
  });

  await suite.check('engine-loop-bounds-to-driven-car', async () => {
    const id = run('vehicles.spawnHere', 'sedan') as number;
    await mount('player to mount');
    await waitFrames(game, 3);
    const on = loops();
    assert(on.engine === 1, `expected 1 engine loop while driving, got ${on.engine}`);
    assert(on.total === 1, `expected only the engine loop, got ${JSON.stringify(on)}`);

    await dismount('player on foot');
    await waitFor(() => loops().total === 0, 5000, 'loops to stop after exit');
    assert(loops().engine === 0, 'engine loop survived exit');

    await clearCars();
    assert(id > 0, 'spawn did not return an id');
  });

  await suite.check('repeated-enter-exit-does-not-accumulate-loops', async () => {
    const id = run('vehicles.spawnHere', 'sedan') as number;
    let peak = 0;
    for (let i = 0; i < 4; i++) {
      await mount(`mount cycle ${i}`);
      await waitFrames(game, 2);
      peak = Math.max(peak, loops().engine);
      await dismount(`dismount cycle ${i}`);
      await waitFrames(game, 2);
    }
    const after = loops();
    assert(peak <= 1, `engine loops peaked at ${peak}, only the current car may have one`);
    assert(after.engine === 0, `engine loops accumulated to ${after.engine}`);
    assert(after.total === 0, `loops accumulated: ${JSON.stringify(after)}`);
    const v = game.vehicles?.all.find((c) => c.id === id);
    assert(!v || !v.state.sirenOn, 'siren state left on after cycling');
    await clearCars();
  });

  await suite.check('siren-stops-on-exit-and-explosion', async () => {
    run('vehicles.spawnHere', 'police');
    await mount('mount the cruiser');
    assert(run('vehicles.siren', true) === true, 'siren did not turn on');
    await waitFor(() => loops().siren === 1, 5000, 'siren loop to start');
    let on = loops();
    assert(on.siren === 1, `siren loop not active, got ${JSON.stringify(on)}`);
    assert(on.engine === 1, 'engine loop missing beside the siren');

    await dismount('exit the cruiser');
    await waitFor(() => loops().siren === 0, 5000, 'siren to stop after exit');
    assert(loops().total === 0, `loops remained after exit: ${JSON.stringify(loops())}`);

    // Re-enter and explode: wreck must tear down siren + engine immediately.
    await mount('re-mount the cruiser');
    assert(run('vehicles.siren', true) === true, 'siren did not re-enable');
    await waitFor(() => loops().siren === 1, 5000, 'siren to restart');
    run('vehicles.explodeCurrent');
    await waitFor(() => !player.isMounted, MOUNT_TIMEOUT, 'ejection after explosion');
    await waitFor(() => loops().total === 0, 5000, 'wreck loops to stop');
    const wrecked = loops();
    assert(wrecked.engine === 0, `engine loop survived the explosion: ${JSON.stringify(wrecked)}`);
    assert(wrecked.siren === 0, `siren loop survived the explosion: ${JSON.stringify(wrecked)}`);
    // The blast also kills the player on foot: later checks need them respawned before
    // entering another car (canInteract requires isAlive).
    await waitFor(() => player.isAlive, ALIVE_TIMEOUT, 'player respawn after the blast');
    await clearCars();
  });

  await suite.check('stolen-voice-heals-without-leaking-handles', async () => {
    await waitFor(() => player.isAlive, ALIVE_TIMEOUT, 'player alive before theft test');
    const id = run('vehicles.spawnHere', 'sedan') as number;
    await mount('mount for theft test');
    await waitFor(() => loops().engine === 1, 5000, 'engine loop before theft');
    const before = voices().loops;

    // Exhaust the loop cap: each new loop steals the quietest existing one, so the
    // vehicle engine voice gets killed behind VehicleAudio's back.
    const handles: { alive: boolean }[] = [];
    for (let i = 0; i < V.maxLoops + 4; i++) handles.push(game.audio.loop('ambient.city.loop'));
    await waitFrames(game, 2);
    assert(voices().loops <= V.maxLoops, `loop cap breached: ${voices().loops}`);

    // Releasing the stolen slots and waiting a few frames must let the engine restart exactly once.
    for (const h of handles) game.audio.stop(h as never);
    await waitFor(() => loops().engine === 1, 8000, 'engine recovery after theft');
    await waitFrames(game, 3);
    assert(loops().engine === 1, 'engine loop duplicated after recovery');
    assert(voices().loops <= before + 2, `voice bookkeeping leaked: ${JSON.stringify(voices())}`);
    assert(id > 0, 'spawn id missing');
    await dismount('dismount after theft recovery');
    await clearCars();
  });

  await suite.check('voice-caps-hold-under-long-churn', async () => {
    for (let cycle = 0; cycle < 3; cycle++) {
      run('vehicles.spawnHere', cycle % 2 === 0 ? 'sedan' : 'suv');
      await mount(`churn mount ${cycle}`);
      await wait(60);
      await dismount(`churn exit ${cycle}`);
      await clearCars();
    }
    await waitFrames(game, 5);
    const stats = voices();
    assert(stats.loops <= V.maxLoops, `loops ${stats.loops} exceeded cap ${V.maxLoops}`);
    assert(stats.oneShots <= V.maxOneShots, `one-shots ${stats.oneShots} exceeded cap`);
    assert(loops().total === 0, `vehicle loops leaked across churn: ${JSON.stringify(loops())}`);
  });

  await suite.check('no-console-errors', () => {
    assert(game.debug.errorCount === errorsAtStart, `${game.debug.errorCount - errorsAtStart} console errors: ${game.debug.errors.join(' | ')}`);
  });

  suite.finish();
}
