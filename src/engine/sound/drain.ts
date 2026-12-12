/**
 * Drain the race's recorded far-call queue (`Race.sounds`, `{ fn, arg }` pairs) into the live
 * `SoundPort`. The `fn` numbers are the Sound Images driver's `ah` function numbers from
 * re/notes/90-sound.md:
 *
 * - 5  ah=5: queue a sound effect on the eight-slot effects queue
 * - 8  ah=8: queue a sound on the second (music) queue
 * - 0x0A ah=0a: start the sound only when no channel slot is already playing it
 * - 6  ah=6: stop everything and clear both queues (the pause screen's call)
 * - 7  ah=7: stop only the song's own tracks (the call before a race)
 *
 * The page used to funnel every fn other than 8/0x0A through `play(arg)`, so the pause's `fn:6`
 * arrived as `play(0)` — a no-op — and the mix kept running through Paused!. Keeping the mapping in
 * one tested helper means game.html and online.html cannot drift apart again.
 */
import type { SoundPort } from './port';

export interface SoundCall {
  fn: number;
  arg: number;
}

export function drainSoundCalls(port: SoundPort, calls: readonly SoundCall[]): void {
  for (const call of calls) {
    switch (call.fn) {
      case 5:
        port.play(call.arg);
        break;
      case 8:
        port.play(call.arg, true);
        break;
      case 0x0A:
        if (!port.isPlaying(call.arg)) port.play(call.arg);
        break;
      case 6:
        port.stopAll();
        break;
      case 7:
        port.stopVoices();
        break;
      default:
        // The race only records 5, 6, 8 and 0x0A; an unknown call behaves like an effect queue
        // request rather than being silently dropped.
        port.play(call.arg);
        break;
    }
  }
}
