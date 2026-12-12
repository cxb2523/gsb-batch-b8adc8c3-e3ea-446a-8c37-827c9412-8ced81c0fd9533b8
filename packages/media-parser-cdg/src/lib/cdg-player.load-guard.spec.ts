import { describe, expect, it, vi } from 'vitest';
import { CDGPlayer } from './cdg-player.js';
import { PACKET_SIZE } from './constants.js';
import type { CdgRenderContext } from './types.js';

/**
 * Regression coverage for rapid track switching at the CDG core layer.
 * A chunked async parse from an older track must never commit its instruction
 * stream (or reset state) after a newer synchronous/async load has claimed the
 * core. Otherwise the winning player's frame loop could execute the stale
 * track's instructions and show the wrong lyrics.
 */
describe('CDGPlayer load generation guard', () => {
  const createMockContext = (): CdgRenderContext =>
    ({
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
      renderFrame: vi.fn(),
    }) satisfies CdgRenderContext;

  it('discards a late commit from a superseded chunked load', async () => {
    const context = createMockContext();
    const player = new CDGPlayer({ context });

    // 300 packets forces a chunk yield after the first 256 (minimum chunk).
    const staleData = new Uint8Array(PACKET_SIZE * 300);
    const staleLoad = player.loadAsync({ data: staleData, chunkPackets: 1 });

    // The async parse has run synchronously up to its first yield; while it is
    // parked on the event loop, a newer (single-packet) track loads sync and
    // claims the core's load token.
    const freshData = new Uint8Array(PACKET_SIZE);
    player.load({ data: freshData });

    await staleLoad;

    // The newer stream owns the core; the stale 300-packet parse did not commit.
    expect(player.instructions).toHaveLength(1);
    expect(player.pc).toBe(0);
    // The sync load reset the context exactly once for the winning stream;
    // the stale continuation must not reset it again on its discarded commit.
    expect(context.reset).toHaveBeenCalledTimes(1);
  });

  it('lets the newest async load commit when loads overlap', async () => {
    const context = createMockContext();
    const player = new CDGPlayer({ context });

    const older = player.loadAsync({
      data: new Uint8Array(PACKET_SIZE * 300),
      chunkPackets: 1,
    });
    const newer = player.loadAsync({
      data: new Uint8Array(PACKET_SIZE * 12),
      chunkPackets: 1,
    });

    await Promise.all([older, newer]);

    // The second load claimed the token and its 12 packets are the committed
    // instruction stream regardless of settlement order.
    expect(player.instructions).toHaveLength(12);
  });
});
