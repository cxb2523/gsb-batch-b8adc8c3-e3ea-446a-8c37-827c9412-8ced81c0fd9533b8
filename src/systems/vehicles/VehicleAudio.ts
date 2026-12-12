import type { V3 } from '../../core/entities';
import type { Game } from '../../core/Game';
import type { Vehicle } from '../../entities/Vehicle';
import type { LoopHandle } from '../audio/api';
import type { SoundId } from '../audio/sounds';
import { VehicleConfig } from './config';

type LoopKind = 'engine' | 'skid' | 'fire' | 'siren';

const LOOP_IDS: Record<LoopKind, SoundId> = {
  engine: 'vehicle.engine.loop',
  skid: 'vehicle.skid.loop',
  fire: 'vehicle.fire.loop',
  siren: 'vehicle.siren.loop',
};

const RANGE2: Record<LoopKind, number> = {
  engine: VehicleConfig.audioDistance ** 2,
  skid: VehicleConfig.audioDistance ** 2,
  fire: 120 ** 2,
  siren: 400 ** 2,
};

/**
 * Owns the looping sounds (engine, skid, fire, siren) of every vehicle.
 *
 * Invariant: at most ONE loop of each kind is registered per vehicle, and every
 * registered handle is live. A handle can die behind our back when the voice pool
 * steals it (cap reached) or the audio graph is unavailable; `reapDeadHandles`
 * drops those entries every frame so the loop is restarted instead of leaking.
 * A vehicle's sounds follow its lifecycle exactly: they start when a controller
 * takes the wheel (or it catches fire) and stop on exit, wreck, explosion,
 * despawn or when it leaves the hearing range.
 */
export class VehicleAudio {
  private readonly loops: Record<LoopKind, Map<Vehicle, LoopHandle>> = {
    engine: new Map(),
    skid: new Map(),
    fire: new Map(),
    siren: new Map(),
  };

  constructor(private readonly game: Game) {}

  update(vehicles: readonly Vehicle[], listener: V3): void {
    this.reapDeadHandles();
    const audio = this.game.audio;
    for (let i = 0; i < vehicles.length; i++) {
      const v = vehicles[i];
      const dx = v.position.x - listener.x;
      const dz = v.position.z - listener.z;
      const d2 = dx * dx + dz * dz;
      const s = v.state;
      const running = v.isAlive && !s.wrecked && v.hasController;
      const engine = this.sync('engine', v, running && d2 < RANGE2.engine);
      if (engine) {
        audio.engine(engine, s.rpm01, v.controls.throttle, s.speedMs);
        audio.setLoopParams(engine, { position: v.position });
      }
      const sliding = running && s.grounded && Math.abs(s.lateralSpeed) > VehicleConfig.handling.skidLateralSpeed && s.speedMs > 3;
      const skid = this.sync('skid', v, sliding && d2 < RANGE2.skid);
      if (skid) audio.setLoopParams(skid, { position: v.position, volume: Math.min(1, Math.abs(s.lateralSpeed) / 12) });
      const fire = this.sync('fire', v, v.isAlive && s.onFire && d2 < RANGE2.fire);
      if (fire) audio.setLoopParams(fire, { position: v.position });
      const siren = this.sync('siren', v, v.isAlive && s.sirenOn && d2 < RANGE2.siren);
      if (siren) audio.setLoopParams(siren, { position: v.position });
    }
  }

  private sync(kind: LoopKind, v: Vehicle, wanted: boolean): LoopHandle | null {
    const map = this.loops[kind];
    let handle = map.get(v) ?? null;
    if (handle && !handle.alive) {
      // Stolen by the voice pool (or never backed by a graph): drop so it can restart.
      map.delete(v);
      handle = null;
    }
    if (wanted && !handle) {
      handle = this.game.audio.loop(LOOP_IDS[kind], { position: v.position });
      if (!handle.alive) {
        // Audio graph unavailable: do not cache a handle that can never produce sound.
        return null;
      }
      if (kind === 'siren') this.game.audio.siren(handle, true);
      map.set(v, handle);
    } else if (!wanted && handle) {
      if (kind === 'siren') this.game.audio.siren(handle, false);
      this.game.audio.stop(handle);
      map.delete(v);
      handle = null;
    }
    return handle;
  }

  /**
   * Removes handles whose voice ended without a stop() call (voice-pool theft,
   * pool killAll on dispose). Without this the per-vehicle maps would grow stale
   * entries forever and the affected vehicle would never get its loop back.
   */
  private reapDeadHandles(): void {
    for (const kind of Object.keys(this.loops) as LoopKind[]) {
      const map = this.loops[kind];
      for (const [v, handle] of map) {
        if (!handle.alive) map.delete(v);
      }
    }
  }

  /** Live loop count per kind (debug/test introspection; dead handles are never counted). */
  activeCount(kind?: LoopKind): number {
    if (kind) {
      let n = 0;
      for (const handle of this.loops[kind].values()) if (handle.alive) n++;
      return n;
    }
    let total = 0;
    for (const k of Object.keys(this.loops) as LoopKind[]) total += this.activeCount(k);
    return total;
  }

  /** True while this vehicle owns a live loop of the kind. */
  hasLoop(v: Vehicle, kind: LoopKind): boolean {
    const handle = this.loops[kind].get(v);
    return !!handle && handle.alive;
  }

  /** Stop everything attached to a vehicle (despawn). Idempotent. */
  remove(v: Vehicle): void {
    for (const kind of Object.keys(this.loops) as LoopKind[]) this.sync(kind, v, false);
  }

  dispose(): void {
    for (const map of Object.values(this.loops)) {
      for (const handle of map.values()) {
        if (handle.alive) this.game.audio.stop(handle);
      }
      map.clear();
    }
  }
}
