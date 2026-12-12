import { describe, expect, it, vi } from 'vitest';
import { CDGPlayer } from './cdg-player.js';
import { PACKETS_PER_SECTOR, SECTORS_PER_SECOND } from './constants.js';
import type { CdgRenderContext } from './types.js';

/**
 * Regression tests for absolute seeking: dragging the progress bar while
 * paused (or backwards) must rebuild the stateful CD+G raster and render the
 * frame at the target timeline position instead of leaving the old frame on
 * screen.
 */
describe('CDGPlayer.seekToTime', () => {
  const createContext = (): CdgRenderContext => {
    const renderFrame = vi.fn();
    return {
      hOffset: 0,
      vOffset: 0,
      keyColor: null,
      backgroundColor: null,
      borderColor: null,
      memoryColor: null,
      clut: new Array(16).fill([0, 0, 0]),
      pixels: new Array(300 * 216).fill(0),
      buffer: new Array(300 * 216).fill(0),
      canvas: {} as HTMLCanvasElement,
      ctx: {} as CanvasRenderingContext2D,
      imageData: {
        data: new Uint8ClampedArray(300 * 216 * 4),
        width: 300,
        height: 216,
      } as unknown as ImageData,
      setCLUTEntry: vi.fn(),
      setPixel: vi.fn(),
      getPixel: vi.fn(() => 0),
      reset: vi.fn(),
      renderFrame,
    } satisfies CdgRenderContext;
  };

  it('replays instructions from the start up to the target packet and renders', () => {
    const context = createContext();
    const afterRender = vi.fn();
    const player = new CDGPlayer({ context, afterRender });

    const execute = vi.fn();
    player.instructions = Array.from({ length: 10 }, () => ({ execute }));
    player.pc = 9;

    // 1 second of CDG timeline = 75 sectors * 4 packets = 300 packets.
    // With only 10 instructions the replay limit clamps to instruction count.
    player.seekToTime({ ms: 1_000 });

    expect(execute).toHaveBeenCalledTimes(10);
    expect(player.pc).toBe(10);
    expect(context.reset).toHaveBeenCalledOnce();
    expect(context.renderFrame).toHaveBeenCalledOnce();
    expect(afterRender).toHaveBeenCalledWith(context);
    expect(player.lastSyncPos).toBe(1_000);
  });

  it('seeks backwards by rebuilding state from packet zero', () => {
    const context = createContext();
    const player = new CDGPlayer({ context });

    const execute = vi.fn();
    player.instructions = Array.from({ length: 5 }, () => ({ execute }));

    player.seekToTime({ ms: 10_000 });
    expect(execute).toHaveBeenCalledTimes(5);
    expect(player.pc).toBe(5);

    execute.mockClear();
    // Seek back to t=0: target packet is 0, so no instruction executes and a
    // fresh empty frame is rendered.
    player.seekToTime({ ms: 0 });
    expect(execute).not.toHaveBeenCalled();
    expect(player.pc).toBe(0);
    expect(context.renderFrame).toHaveBeenCalledTimes(2);
  });

  it('maps milliseconds to the CDG packet clock used by the frame loop', () => {
    const context = createContext();
    const player = new CDGPlayer({ context });
    const execute = vi.fn();
    // Enough instructions for ~100ms of timeline.
    const packetRate = SECTORS_PER_SECOND * PACKETS_PER_SECTOR;
    const instructionCount = Math.ceil((packetRate * 100) / 1000) + 5;
    player.instructions = Array.from({ length: instructionCount }, () => ({
      execute,
    }));

    player.seekToTime({ ms: 100 });

    const expectedPackets = Math.floor((packetRate * 100) / 1000);
    expect(execute).toHaveBeenCalledTimes(expectedPackets);
    expect(player.pc).toBe(expectedPackets);
  });

  it('treats non-finite and negative times as zero', () => {
    const context = createContext();
    const player = new CDGPlayer({ context });
    const execute = vi.fn();
    player.instructions = [{ execute }];

    player.seekToTime({ ms: Number.NaN });
    expect(execute).not.toHaveBeenCalled();
    expect(player.pc).toBe(0);

    player.seekToTime({ ms: -500 });
    expect(execute).not.toHaveBeenCalled();
  });
});
