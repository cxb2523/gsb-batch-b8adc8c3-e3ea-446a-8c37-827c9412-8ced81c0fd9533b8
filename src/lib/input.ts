import { audioManager } from './audio';

/**
 * Unified input engine — the single source of truth for the 9 game keys.
 *
 * Keyboard and touch input never keep their own "pressed" state. Every press
 * or release from every input device flows through this engine, which keeps one
 * boolean state per key, reference-counted per physical source (keyboard vs.
 * individual touch points). A key is pressed while at least one source holds it
 * and is released exactly when its last source goes away. This makes it
 * impossible for two devices to disagree about a key, for a second finger on
 * the same zone to release a key held by another finger, or for "ghost" keys to
 * survive cancellations, window blur, screen changes or restarts.
 *
 * All data structures are bounded by the fixed key count (9) and the number of
 * simultaneously active touch points, so they cannot grow with the number of
 * operations performed during a long session.
 */

export const KEY_COUNT = 9;

/** Keyboard event.code -> canonical key index (0..8, matches playerState order). */
export const CODE_TO_INDEX: Readonly<Record<string, number>> = Object.freeze({
  KeyA: 0,
  KeyS: 1,
  KeyD: 2,
  KeyF: 3,
  Space: 4,
  KeyJ: 5,
  KeyK: 6,
  KeyL: 7,
  Semicolon: 8,
});

/**
 * Touch zone index (overlay layout: 0..3 top row, 4..7 top row continued,
 * 8 = bottom bar) -> canonical key index. The bottom bar is the Space key even
 * though it is the last zone, mirroring the physical keyboard grouping.
 */
export const ZONE_TO_INDEX: readonly number[] = Object.freeze([
  0, 1, 2, 3, 5, 6, 7, 8, 4,
]);

/** Canonical key index -> audio map key (must match the KEYS array in lib/audio.ts). */
const INDEX_TO_AUDIO_KEY: readonly string[] = [
  'a',
  's',
  'd',
  'f',
  ' ',
  'j',
  'k',
  'l',
  ';',
];

type Listener = (state: readonly boolean[]) => void;

const RELEASED_SNAPSHOT = '0,0,0,0,0,0,0,0,0';

class InputEngine {
  /** The one authoritative per-key state: index 0..8, pressed === true. */
  private readonly pressed: boolean[] = new Array(KEY_COUNT).fill(false);
  /** Reference count of every source currently holding each key. */
  private readonly refCounts: number[] = new Array(KEY_COUNT).fill(0);
  /** touch identifier -> key index, for multi-touch tracking. Bounded by active touches. */
  private readonly touchSources = new Map<number, number>();
  /** True while the keyboard source holds a key — used to swallow key auto-repeat. */
  private readonly keyboardHeld: boolean[] = new Array(KEY_COUNT).fill(false);

  private readonly listeners = new Set<Listener>();

  /** Snapshot copy safe to store in React state. */
  getState(): boolean[] {
    return [...this.pressed];
  }

  /**
   * Stable string snapshot for useSyncExternalStore: recomputed only on
   * transitions, so repeated calls between changes return the identical string
   * (no allocations on the hot path, no tearing warnings).
   */
  private cachedSerial = RELEASED_SNAPSHOT;
  getSerializedState(): string {
    return this.cachedSerial;
  }

  isPressed(index: number): boolean {
    return this.pressed[index] === true;
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit() {
    this.cachedSerial = this.pressed.map((value) => (value ? '1' : '0')).join(',');
    // Hand out a fresh snapshot so subscribers never mutate engine internals.
    const snapshot = this.getState();
    for (const listener of this.listeners) {
      listener(snapshot);
    }
  }

  /**
   * Add one source to a key. No-op (and silent) if this exact source already
   * holds it. Returns true only when the key transitions from released to
   * pressed, so callers can drive one-shot side effects from the transition.
   *
   * For touch sources the ownership bookkeeping (touchSources) is owned by the
   * public touch methods, so the duplicate check is limited to the keyboard
   * source here.
   */
  private addSource(index: number, source: 'keyboard' | number): boolean {
    if (index < 0 || index >= KEY_COUNT) return false;

    if (source === 'keyboard') {
      if (this.keyboardHeld[index]) return false;
      this.keyboardHeld[index] = true;
    }

    const wasPressed = this.refCounts[index] > 0;
    this.refCounts[index] += 1;
    this.pressed[index] = true;
    return !wasPressed;
  }

  /**
   * Remove one source from a key. The key stays pressed while any other source
   * still holds it (e.g. second finger on the same zone, or touch + keyboard).
   * Returns true only when the key transitions to fully released.
   *
   * Touch ownership is verified by the caller before invoking this method, so
   * only the keyboard source needs an internal held-flag check here.
   */
  private removeSource(index: number, source: 'keyboard' | number): boolean {
    if (index < 0 || index >= KEY_COUNT) return false;

    if (source === 'keyboard') {
      if (!this.keyboardHeld[index]) return false;
      this.keyboardHeld[index] = false;
    }

    if (this.refCounts[index] <= 0) return false;

    this.refCounts[index] -= 1;
    if (this.refCounts[index] === 0) {
      this.pressed[index] = false;
      return true;
    }
    return false;
  }

  // ---- Public device API -------------------------------------------------

  /** Keyboard key down. Auto-repeat events are ignored. */
  pressKeyboard(index: number): boolean {
    if (!this.addSource(index, 'keyboard')) return false;
    this.startNote(index);
    this.emit();
    return true;
  }

  /** Keyboard key up. Safe to call for a key the keyboard never held. */
  releaseKeyboard(index: number): boolean {
    if (!this.removeSource(index, 'keyboard')) return false;
    this.stopNote(index);
    this.emit();
    return true;
  }

  /**
   * A touch point presses a key. If the same touch point previously held a
   * different key (finger slide), the old key is released first and the whole
   * transition emits exactly once, so listeners never observe an intermediate
   * state. Multiple touch points on the same key are reference-counted.
   */
  pressTouch(touchId: number, index: number): void {
    if (index < 0 || index >= KEY_COUNT) return;

    const previous = this.touchSources.get(touchId);
    if (previous === index) return;

    let changed = false;
    if (previous !== undefined) {
      if (this.removeSource(previous, touchId)) {
        this.stopNote(previous);
        changed = true;
      }
      this.touchSources.delete(touchId);
    }

    this.touchSources.set(touchId, index);
    if (this.addSource(index, touchId)) {
      this.startNote(index);
      changed = true;
    }

    if (changed) this.emit();
  }

  /** Release whatever key this touch point currently holds. */
  releaseTouch(touchId: number): void {
    const index = this.touchSources.get(touchId);
    if (index === undefined) return;

    if (this.removeSource(index, touchId)) {
      this.stopNote(index);
      this.emit();
    }
    this.touchSources.delete(touchId);
  }

  /** A touch point slides to a new zone (-1 means outside every zone). */
  moveTouch(touchId: number, index: number): void {
    if (index < 0) {
      this.releaseTouch(touchId);
    } else {
      this.pressTouch(touchId, index);
    }
  }

  /**
   * Forget every active touch point. Used when the touch surface is torn down
   * (overlay unmount) so a finger the DOM can no longer report on can never
   * leave a key stuck down. Keyboard-held keys are intentionally untouched.
   */
  clearAllTouches(): void {
    if (this.touchSources.size === 0) return;

    const heldKeys = new Set<number>(this.touchSources.values());
    let changed = false;
    for (const [touchId, index] of this.touchSources) {
      if (this.removeSource(index, touchId)) changed = true;
    }
    this.touchSources.clear();

    if (changed) {
      // Every key that fully transitioned gets its note stopped; keys still
      // held by the keyboard keep sounding (state and audio stay in sync).
      for (const index of heldKeys) {
        if (!this.pressed[index]) {
          this.stopNote(index);
        }
      }
      this.emit();
    }
  }

  /**
   * Full reset for win / restart / level change / leaving the game. Releases
   * every source (keyboard and all touches) and stops all audio. The engine
   * returns to the all-released baseline and all maps are empty.
   */
  reset(): void {
    const hadState =
      this.touchSources.size > 0 || this.refCounts.some((count) => count > 0);

    this.touchSources.clear();
    for (let i = 0; i < KEY_COUNT; i++) {
      this.refCounts[i] = 0;
      this.pressed[i] = false;
      this.keyboardHeld[i] = false;
    }

    if (hadState) {
      this.stopAllNotes();
      this.emit();
    }
  }

  // ---- Audio -------------------------------------------------------------

  private startNote(index: number) {
    if (!audioManager.isInitialized()) {
      // First interaction also unlocks/resumes the WebAudio context.
      void audioManager.start();
    }
    audioManager.playNote(INDEX_TO_AUDIO_KEY[index]);
  }

  private stopNote(index: number) {
    audioManager.releaseNote(INDEX_TO_AUDIO_KEY[index]);
  }

  private stopAllNotes() {
    audioManager.releaseAll();
  }
}

export const inputEngine = new InputEngine();
