/**
 * Trip-hazard guards for the audio lifecycle wiring in the two browser entry points. The scheduler
 * itself is tested in test/hal/soundScheduler.test.ts; this file pins the page-side connections that
 * only exist in the DOM entry modules (which cannot be imported under the node test environment):
 * the race's ah=6 pause call must reach stopAll through the shared drain, the race pause state must
 * hold/resume the SoundOutput, and F3 sound-off must release the graph rather than only flag the driver.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const root = process.cwd();
const gameMain = readFileSync(join(root, 'src/app/game/main.ts'), 'utf8');
const onlineMain = readFileSync(join(root, 'src/app/online/main.ts'), 'utf8');
const drain = readFileSync(join(root, 'src/engine/sound/drain.ts'), 'utf8');
const output = readFileSync(join(root, 'src/hal/audio/SoundOutput.ts'), 'utf8');

describe('game.html audio wiring', () => {
  it('drains race sound calls through the ah-function mapper (so pause fn 6 stops all)', () => {
    expect(gameMain).toContain("from '../../engine/sound/drain'");
    expect(gameMain).toContain('drainSoundCalls(sound, race!.sounds)');
    expect(drain).toContain('case 6:');
    expect(drain).toContain('port.stopAll()');
    // The old inline fall-through that turned fn 6 into play(0) must be gone.
    expect(gameMain).not.toMatch(/for \(const \{ fn, arg \} of race!\.sounds\)/);
  });

  it('holds and resumes the output with the race pause state each frame', () => {
    expect(gameMain).toMatch(/if \(race\?\.paused\) sound\.pause\(\); else sound\.resume\(\);/);
  });

  it('gates the per-frame pump on the sound device being the active port and a live context', () => {
    expect(gameMain).toContain('fe.sound === sound && sound.running');
  });

  it('releases the audio graph when F3 selects NONE and rebuilds it when BLASTER returns', () => {
    expect(gameMain).toMatch(/delete fe\.sound;\s*sound\.stop\(\)/);
    expect(gameMain).toMatch(/fe\.sound = sound;\s*sound\.start\(\)/);
    // Gesture unlock must not revive a disposed output while NONE is selected.
    expect(gameMain).toContain('const wakeSound = (): void => { if (sound && fe.sound === sound) sound.start(); };');
  });

  it('delivers the pause ah=6 recorded inside the step that opens the pause banner', () => {
    // The pause-trigger branch returns before the normal per-step drain, so it must drain itself.
    expect(gameMain).toMatch(/if \(race!\.paused\) \{[\s\S]{0,260}?drainSoundCalls\(sound, race!\.sounds\)/);
  });
});

describe('online.html audio wiring', () => {
  it('uses the shared drain mapper for the netplay race queue', () => {
    expect(onlineMain).toContain("from '../../engine/sound/drain'");
    expect(onlineMain).toContain('drainSoundCalls(sound, r.sounds)');
    expect(onlineMain).not.toMatch(/for \(const \{ fn, arg \} of r\.sounds\)/);
  });
});

describe('SoundOutput lifecycle surface', () => {
  it('offers pause/resume/stop and generation cancellation', () => {
    for (const method of ['pause(): void', 'resume(): void', 'stop(): void', 'cancelSources', 'startGeneration']) {
      expect(output, `SoundOutput should define ${method}`).toContain(method);
    }
    // Rapid switches go through the unconditional driver latch, not the coalescing setSong guard.
    expect(output).toContain('this.driver.requestSong(n)');
    expect(readFileSync(join(root, 'src/engine/sound/driver.ts'), 'utf8')).toContain('requestSong(song: number)');
  });
});
