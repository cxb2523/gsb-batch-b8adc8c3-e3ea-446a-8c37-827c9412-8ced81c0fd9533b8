import { describe, expect, it } from 'vitest';
import type { Game } from '../../src/core/Game';
import type { LoopHandle, AudioApi, LoopParams, PlayOptions } from '../../src/systems/audio/api';
import type { SoundId } from '../../src/systems/audio/sounds';
import { VehicleAudio } from '../../src/systems/vehicles/VehicleAudio';

interface FakeVehicleState {
  rpm01: number;
  speedMs: number;
  lateralSpeed: number;
  grounded: boolean;
  onFire: boolean;
  wrecked: boolean;
  sirenOn: boolean;
}

interface FakeVehicle {
  isAlive: boolean;
  hasController: boolean;
  isPolice: boolean;
  position: { x: number; y: number; z: number };
  state: FakeVehicleState;
  controls: { throttle: number };
}

function makeVehicle(overrides: Partial<FakeVehicle> = {}): FakeVehicle {
  return {
    isAlive: true,
    hasController: true,
    isPolice: false,
    position: { x: 0, y: 0, z: 0 },
    state: {
      rpm01: 0.2,
      speedMs: 5,
      lateralSpeed: 0,
      grounded: true,
      onFire: false,
      wrecked: false,
      sirenOn: false,
    },
    controls: { throttle: 0.5 },
    ...overrides,
  };
}

interface StartedLoop {
  handle: LoopHandle;
  id: SoundId;
  stopped: boolean;
}

/** Records every loop start/stop and can simulate the voice pool stealing voices. */
class FakeAudio implements AudioApi {
  private nextId = 1;
  readonly started: StartedLoop[] = [];
  readonly sirensOn: number[] = [];
  readonly sirensOff: number[] = [];
  readonly stops: number[] = [];

  get liveLoops(): StartedLoop[] {
    return this.started.filter((l) => !l.stopped && l.handle.alive);
  }

  loop(id: SoundId, _opts?: PlayOptions): LoopHandle {
    const handle: LoopHandle = { id: this.nextId++, sound: id, alive: true };
    this.started.push({ handle, id, stopped: false });
    return handle;
  }

  stop(handle: LoopHandle): void {
    const entry = this.started.find((l) => l.handle.id === handle.id);
    if (entry && !entry.stopped) {
      entry.stopped = true;
      this.stops.push(handle.id);
    }
    handle.alive = false;
  }

  /** Kills the voice behind a handle without a stop() call, like VoicePool theft / killAll. */
  steal(handle: LoopHandle): void {
    handle.alive = false;
  }

  siren(handle: LoopHandle, on: boolean): void {
    (on ? this.sirensOn : this.sirensOff).push(handle.id);
  }

  play(): void {}
  setLoopParams(_handle: LoopHandle, _params: LoopParams): void {}
  engine(): void {}
  setListener(): void {}
  setBusVolume(): void {}
  getBusVolume(): number {
    return 1;
  }
  radio(): void {}
  resume(): void {}
}

function harness(): { audio: FakeAudio; va: VehicleAudio; game: Game } {
  const audio = new FakeAudio();
  const game = { audio } as unknown as Game;
  const va = new VehicleAudio(game);
  return { audio, va, game };
}

const ORIGIN = { x: 0, y: 0, z: 0 };

describe('VehicleAudio lifecycle', () => {
  it('starts one engine loop per controlled vehicle and stops it on exit', () => {
    const { audio, va } = harness();
    const v = makeVehicle();
    va.update([v as never], ORIGIN);
    expect(va.activeCount('engine')).toBe(1);
    expect(audio.liveLoops).toHaveLength(1);

    v.hasController = false; // player exits
    va.update([v as never], ORIGIN);
    expect(va.activeCount('engine')).toBe(0);
    expect(audio.liveLoops).toHaveLength(0);
    expect(audio.stops).toHaveLength(1);
  });

  it('keeps exactly one engine voice across repeated enter/exit cycles', () => {
    const { audio, va } = harness();
    const v = makeVehicle();
    for (let i = 0; i < 50; i++) {
      v.hasController = true;
      va.update([v as never], ORIGIN);
      expect(va.activeCount('engine')).toBe(1);
      v.hasController = false;
      va.update([v as never], ORIGIN);
      expect(va.activeCount('engine')).toBe(0);
    }
    expect(audio.started).toHaveLength(50);
    expect(audio.liveLoops).toHaveLength(0);
  });

  it('does not start an engine for uncontrolled or wrecked vehicles', () => {
    const { va } = harness();
    const parked = makeVehicle({ hasController: false });
    const wreck = makeVehicle({ state: { ...makeVehicle().state, wrecked: true } });
    va.update([parked as never, wreck as never], ORIGIN);
    expect(va.activeCount()).toBe(0);
  });

  it('stops every loop when a vehicle despawns, even mid-fire and mid-siren', () => {
    const { audio, va } = harness();
    const v = makeVehicle({
      isPolice: true,
      state: { ...makeVehicle().state, sirenOn: true, onFire: true },
    });
    va.update([v as never], ORIGIN);
    expect(va.hasLoop(v as never, 'engine')).toBe(true);
    expect(va.hasLoop(v as never, 'siren')).toBe(true);
    expect(va.hasLoop(v as never, 'fire')).toBe(true);
    const before = audio.liveLoops.length;
    expect(before).toBe(3);

    va.remove(v as never);
    expect(va.activeCount()).toBe(0);
    expect(audio.liveLoops).toHaveLength(0);
    // remove() is idempotent
    va.remove(v as never);
    expect(va.activeCount()).toBe(0);
  });

  it('reaps a voice stolen by the voice pool and restarts the loop on the next frame', () => {
    const { audio, va } = harness();
    const v = makeVehicle();
    va.update([v as never], ORIGIN);
    const first = audio.started[0];
    expect(va.activeCount('engine')).toBe(1);

    audio.steal(first.handle); // VoicePool cap reached: quietest loop killed, no stop() call
    expect(va.activeCount('engine')).toBe(0); // dead handle never counted
    va.update([v as never], ORIGIN); // reaped + restarted
    expect(va.activeCount('engine')).toBe(1);
    expect(audio.started).toHaveLength(2);
    expect(audio.started[1].handle.alive).toBe(true);

    // A second update must not start a duplicate
    va.update([v as never], ORIGIN);
    expect(va.activeCount('engine')).toBe(1);
    expect(audio.started).toHaveLength(2);
  });

  it('silences the siren when sirenOn turns off (exit / explosion / stand-down)', () => {
    const { audio, va } = harness();
    const v = makeVehicle({ isPolice: true, state: { ...makeVehicle().state, sirenOn: true } });
    va.update([v as never], ORIGIN);
    const sirenHandle = audio.started.find((l) => l.id === 'vehicle.siren.loop')!.handle;
    expect(audio.sirensOn).toContain(sirenHandle.id);

    v.state.sirenOn = false;
    va.update([v as never], ORIGIN);
    expect(va.hasLoop(v as never, 'siren')).toBe(false);
    expect(audio.sirensOff).toContain(sirenHandle.id);
    expect(audio.liveLoops.find((l) => l.id === 'vehicle.siren.loop')).toBeUndefined();
  });

  it('starts and stops the fire loop with the burning state', () => {
    const { va } = harness();
    const v = makeVehicle({ hasController: false, state: { ...makeVehicle().state, onFire: true } });
    va.update([v as never], ORIGIN);
    expect(va.hasLoop(v as never, 'fire')).toBe(true);
    expect(va.hasLoop(v as never, 'engine')).toBe(false);

    v.state.onFire = false;
    va.update([v as never], ORIGIN);
    expect(va.activeCount()).toBe(0);
  });

  it('stops loops that leave hearing range and restarts them on return', () => {
    const { audio, va } = harness();
    const v = makeVehicle();
    const near = ORIGIN;
    va.update([v as never], near);
    expect(va.activeCount('engine')).toBe(1);

    v.position.x = 500; // far beyond the 60 m engine range
    va.update([v as never], near);
    expect(va.activeCount('engine')).toBe(0);

    v.position.x = 0;
    va.update([v as never], near);
    expect(va.activeCount('engine')).toBe(1);
    expect(audio.started.length).toBeGreaterThanOrEqual(2);
  });

  it('bounds total live loops under many vehicles and rapid churn', () => {
    const { audio, va } = harness();
    const vehicles: FakeVehicle[] = [];
    for (let i = 0; i < 40; i++) {
      const v = makeVehicle({ position: { x: i, y: 0, z: 0 } });
      vehicles.push(v);
      va.update(vehicles as never, ORIGIN);
    }
    const peak = va.activeCount();
    expect(peak).toBeLessThanOrEqual(vehicles.length);
    expect(audio.liveLoops.length).toBe(peak);

    // Churn: flip controllers on/off for every vehicle every frame.
    for (let frame = 0; frame < 30; frame++) {
      for (const v of vehicles) v.hasController = frame % 2 === 0;
      va.update(vehicles as never, ORIGIN);
      // Never more than one loop of a kind per vehicle
      expect(va.activeCount()).toBeLessThanOrEqual(vehicles.length * 2);
    }
    for (const v of vehicles) v.hasController = false;
    va.update(vehicles as never, ORIGIN);
    expect(va.activeCount()).toBe(0);
    expect(audio.liveLoops).toHaveLength(0);
  });

  it('dispose stops and forgets every loop', () => {
    const { audio, va } = harness();
    const a = makeVehicle({ position: { x: 1, y: 0, z: 0 } });
    const b = makeVehicle({
      isPolice: true,
      position: { x: 2, y: 0, z: 0 },
      state: { ...makeVehicle().state, sirenOn: true },
    });
    va.update([a as never, b as never], ORIGIN);
    expect(va.activeCount()).toBeGreaterThan(0);
    va.dispose();
    expect(va.activeCount()).toBe(0);
    expect(audio.liveLoops).toHaveLength(0);
  });
});
