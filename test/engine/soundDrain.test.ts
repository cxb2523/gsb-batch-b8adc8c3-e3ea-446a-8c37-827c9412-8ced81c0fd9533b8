/**
 * The race's recorded far-call queue is drained through src/engine/sound/drain.ts, which maps the
 * driver's ah function numbers to the SoundPort methods. The pause screen records fn 6 (ah=6, stop
 * everything); before this helper existed the page's fall-through dispatched it as `play(0)`, so the
 * mix kept running through Paused!.
 */
import { describe, it, expect } from 'vitest';
import { drainSoundCalls } from '../../src/engine/sound/drain';
import type { SoundPort } from '../../src/engine/sound/port';

class MockPort implements SoundPort {
  readonly calls: string[] = [];
  readonly playing = new Set<number>();
  setSong(n: number): void { this.calls.push(`setSong:${n}`); }
  songPlaying(n: number): boolean { return false; }
  play(n: number, music = false): void { this.calls.push(`play:${n}:${music ? 'music' : 'fx'}`); }
  isPlaying(n: number): boolean { return this.playing.has(n); }
  stopAll(): void { this.calls.push('stopAll'); }
  stopVoices(): void { this.calls.push('stopVoices'); }
  engine(car: number, pitch: number, running: boolean): void { this.calls.push(`engine:${car}:${pitch}:${running}`); }
}

describe('drainSoundCalls', () => {
  it('maps ah=5/8/6/7 and ah=0a to the right port calls', () => {
    const port = new MockPort();
    drainSoundCalls(port, [
      { fn: 5, arg: 0x0e },     // a race effect
      { fn: 8, arg: 1 },       // the second queue
      { fn: 0x0a, arg: 6 },    // play-if-not-already
      { fn: 6, arg: 0 },       // the pause's ah=6: stop everything
      { fn: 7, arg: 0 },       // the pre-race ah=7: song tracks only
    ]);
    expect(port.calls).toEqual([
      'play:14:fx',
      'play:1:music',
      'play:6:fx',
      'stopAll',
      'stopVoices',
    ]);
  });

  it('does not re-queue an ah=0a sound that is already on a channel', () => {
    const port = new MockPort();
    port.playing.add(6);
    drainSoundCalls(port, [{ fn: 0x0a, arg: 6 }, { fn: 0x0a, arg: 9 }]);
    expect(port.calls).toEqual(['play:9:fx']);
  });

  it('routes an unknown fn to the effect queue instead of dropping it', () => {
    const port = new MockPort();
    drainSoundCalls(port, [{ fn: 99, arg: 3 }]);
    expect(port.calls).toEqual(['play:3:fx']);
  });

  it('drains an empty queue without touching the port', () => {
    const port = new MockPort();
    drainSoundCalls(port, []);
    expect(port.calls).toEqual([]);
  });
});
