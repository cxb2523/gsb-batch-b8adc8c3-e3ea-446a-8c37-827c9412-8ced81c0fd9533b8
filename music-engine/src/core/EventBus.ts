import type { EngineErrorCode } from './types';

/** Minimal typed pub/sub used for UI updates, visualizer pulses and errors. */
export type EngineEventMap = {
  state: { status: string };
  style: { styleId: string };
  /** The committed seed selection — always the current value, even mid-swap. */
  seed: { seed: string };
  parameter: { styleId: string; name: string; value: number | string | boolean };
  preset: { styleId: string; presetId: string };
  error: { scope: string; message: string; code?: EngineErrorCode; params?: Record<string, string> };
  /** Fired when an event is dispatched to an instrument (visualizer food). */
  note: {
    event: {
      type: string;
      instrument?: string;
      pitch?: number;
      velocity?: number;
      pan?: number;
      metadata?: { section?: string; role?: string };
    };
  };
  /** A style/seed swap at a musical boundary is starting / finishing. */
  transition: { phase: 'begin' | 'end' };
};

type Listener = (payload: any) => void;

export class EventBus {
  private listeners = new Map<string, Set<Listener>>();

  on<K extends keyof EngineEventMap>(kind: K, cb: (payload: EngineEventMap[K]) => void): () => void {
    let set = this.listeners.get(kind as string);
    if (!set) {
      set = new Set();
      this.listeners.set(kind as string, set);
    }
    set.add(cb as Listener);
    return () => set!.delete(cb as Listener);
  }

  emit<K extends keyof EngineEventMap>(kind: K, payload: EngineEventMap[K]): void {
    const set = this.listeners.get(kind as string);
    if (!set) return;
    for (const cb of [...set]) {
      try {
        cb(payload);
      } catch (err) {
        // A broken UI listener must never take down the audio engine.
        console.error('[EventBus] listener error', err);
      }
    }
  }
}
