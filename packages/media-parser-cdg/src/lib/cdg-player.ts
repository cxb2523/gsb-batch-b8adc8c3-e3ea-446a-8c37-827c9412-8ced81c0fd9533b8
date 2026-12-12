import {
  PACKET_SIZE,
  PACKETS_PER_SECTOR,
  SECTORS_PER_SECOND,
} from './constants.js';
import { CDGContext } from './cdg-context.js';
import { CDGParser } from './cdg-parser.js';
import { DEFAULT_ASYNC_PARSE_CHUNK_PACKETS } from './utils/runtime.constants.js';
import {
  cancelFrame,
  now,
  requestFrame,
  resolvePacketsPerChunk,
  yieldToEventLoop,
} from './utils/runtime.functions.js';
import type {
  AnimationFrameHandle,
  ByteLike,
  CdgInstructionLike,
  CdgPlayerOptions,
  CdgRenderContext,
} from './types.js';

/**
 * CDGPlayer executes instruction packets and keeps frame advancement in sync
 * with the audio timeline supplied by the host runtime.
 */
export class CDGPlayer {
  instructions: CdgInstructionLike[] = [];
  pc = -1;
  frameId: AnimationFrameHandle | null = null;
  pos = 0;
  lastSyncPos: number | null = null;
  lastTimestamp: number | null = null;

  context: CdgRenderContext;
  afterRender: ((context: CdgRenderContext) => void) | undefined;

  /**
   * Monotonic token for instruction-stream loads. A chunked `loadAsync` may
   * still be parsing (and yielding to the event loop) when a newer track
   * claims the core; its final commit must never overwrite the newer stream.
   * Every load claims a fresh token and only the latest load is allowed to
   * publish its parsed instructions and reset the raster state.
   */
  private loadToken = 0;

  /**
   * Creates a low-level CD+G player with optional injected render context.
   */
  constructor({
    contextOptions = {},
    context,
    afterRender,
  }: CdgPlayerOptions = {}) {
    this.context = context ?? this.createContext({ contextOptions });
    this.afterRender = afterRender;
  }

  /**
   * Frame loop callback that advances program counter using elapsed playback time.
   */
  update = (timestamp = now()): CDGPlayer => {
    if (this.pc === -1) {
      return this;
    }

    this.frameId = requestFrame({ callback: this.update });

    if (this.lastSyncPos != null && this.lastTimestamp != null) {
      this.pos = this.lastSyncPos + (timestamp - this.lastTimestamp);
    } else {
      const last = this.lastTimestamp ?? timestamp;
      this.pos += timestamp - last;
      this.lastTimestamp = timestamp;
    }

    const newPc = Math.floor(
      SECTORS_PER_SECOND * PACKETS_PER_SECTOR * (this.pos / 1000),
    );
    const ffAmount = newPc - this.pc;
    if (ffAmount > 0) {
      this.fastForward({ count: ffAmount });
      this.render();
    }

    return this;
  };

  /**
   * Factory for render context creation (override in tests/custom builds).
   */
  createContext({
    contextOptions,
  }: {
    contextOptions?: Partial<ConstructorParameters<typeof CDGContext>[0]>;
  }): CdgRenderContext {
    return new CDGContext(contextOptions);
  }

  /**
   * Synchronously parses and loads full CD+G data into executable instructions.
   */
  load({ data }: { data: ByteLike }): CDGPlayer {
    // Claim the newest load token so any still-chunking async parse commits
    // nothing once this synchronous load takes over the core.
    const token = ++this.loadToken;
    const parser = new CDGParser();
    const parsedInstructions = parser.parseInstructions({ bytes: data });

    if (token !== this.loadToken) {
      return this;
    }

    this.instructions = parsedInstructions;
    this.reset();
    return this;
  }

  /**
   * Asynchronously parses and loads CD+G data in chunks to avoid long main-thread blocks.
   */
  async loadAsync({
    data,
    chunkPackets = DEFAULT_ASYNC_PARSE_CHUNK_PACKETS,
  }: {
    data: ByteLike;
    chunkPackets?: number;
  }): Promise<CDGPlayer> {
    const token = ++this.loadToken;
    const parser = new CDGParser();
    const parsedInstructions: CdgInstructionLike[] = [];
    const packetsPerChunk = resolvePacketsPerChunk({ chunkPackets });
    let packetsSinceYield = 0;

    for (let offset = 0; offset < data.length; offset += PACKET_SIZE) {
      parsedInstructions.push(parser.parseInstruction({ bytes: data, offset }));
      packetsSinceYield += 1;

      if (packetsSinceYield >= packetsPerChunk) {
        packetsSinceYield = 0;
        await yieldToEventLoop();

        // A newer load claimed the core while we were yielding; discard this
        // parse instead of committing stale instructions/resetting the raster.
        if (token !== this.loadToken) {
          return this;
        }
      }
    }

    if (token !== this.loadToken) {
      return this;
    }

    this.instructions = parsedInstructions;
    this.reset();
    return this;
  }

  /**
   * Resets playback counters and raster context state.
   */
  reset(): CDGPlayer {
    this.pc = 0;
    this.pos = 0;
    this.lastSyncPos = null;
    this.lastTimestamp = null;
    this.context.reset();
    return this;
  }

  /**
   * Renders the current context frame and fires optional afterRender hook.
   */
  render(): CDGPlayer {
    this.context.renderFrame();
    this.afterRender?.(this.context);
    return this;
  }

  /**
   * Executes one instruction against current render context.
   */
  executeInstruction({
    instruction,
  }: {
    instruction: CdgInstructionLike | undefined;
  }): CDGPlayer {
    instruction?.execute(this.context);
    return this;
  }

  /**
   * Advances by a single instruction packet.
   */
  step(): CDGPlayer {
    if (this.pc >= 0 && this.pc < this.instructions.length) {
      this.executeInstruction({ instruction: this.instructions[this.pc] });
      this.pc += 1;
    } else {
      this.pc = -1;
      this.stop();
    }

    return this;
  }

  /**
   * Advances multiple instruction packets.
   */
  fastForward({ count = 1 }: { count?: number }): CDGPlayer {
    const max = this.pc + count;
    while (this.pc >= 0 && this.pc < max) {
      this.step();
    }
    return this;
  }

  /**
   * Starts frame scheduling.
   */
  play(): CDGPlayer {
    if (this.frameId == null) {
      this.frameId = requestFrame({ callback: this.update });
      this.lastTimestamp = now();
    }
    return this;
  }

  /**
   * Stops frame scheduling.
   */
  stop(): CDGPlayer {
    cancelFrame({ id: this.frameId });
    this.frameId = null;
    this.lastSyncPos = null;
    return this;
  }

  /**
   * Synchronizes CD+G playback position to external audio timeline (milliseconds).
   */
  sync({ ms }: { ms: number }): CDGPlayer {
    this.lastSyncPos = ms;
    this.lastTimestamp = now();
    return this;
  }

  /**
   * Seeks the CDG raster to an absolute timeline position and renders the frame
   * at that point immediately.
   *
   * CD+G instructions are stateful (palette + indexed pixels), so a seek that
   * moves backwards — or a seek while the frame loop is paused — cannot be
   * satisfied by merely re-anchoring the clock. We rebuild raster state from
   * packet zero, replay every instruction up to the target packet, and paint
   * the result. The scheduled frame loop (if any) then continues from the
   * re-anchored clock and rebuilt program counter.
   */
  seekToTime({ ms }: { ms: number }): CDGPlayer {
    const clampedMs = Number.isFinite(ms) ? Math.max(0, ms) : 0;
    const targetPacket = Math.floor(
      SECTORS_PER_SECOND * PACKETS_PER_SECTOR * (clampedMs / 1000),
    );
    const replayLimit = Math.min(targetPacket, this.instructions.length);

    // Rebuild palette/raster memory from the initial CDG state.
    this.pc = 0;
    this.pos = clampedMs;
    this.context.reset();

    while (this.pc >= 0 && this.pc < replayLimit) {
      this.step();
    }

    // Re-anchor the running clock so the next animation frame advances from the
    // seek target instead of the old playback position.
    this.lastSyncPos = clampedMs;
    this.lastTimestamp = now();
    this.render();
    return this;
  }
}

export default CDGPlayer;
