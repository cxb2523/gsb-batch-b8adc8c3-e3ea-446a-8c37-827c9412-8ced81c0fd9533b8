import init, { PinkNoiseModule } from "clawdio-pink-noise";
import type {
  AudioWorkletEventMessage,
  AudioWorkletInitWasmEvent,
} from "./types";
import { initWasm } from "./utils";

export interface PinkNoiseEventInitModule
  extends AudioWorkletEventMessage<PinkNoiseOptions> {
  type: "init-module";
  data: PinkNoiseOptions;
}

export interface PinkNoiseEventSetBufferSize
  extends AudioWorkletEventMessage<number> {
  type: "set-buffer-size";
  data: number;
}

export type PinkNoiseOptions = {
  bufferSize: number;
};

// Mirror the bounds enforced inside the Rust module.
const MIN_BUFFER_SIZE = 1;
const MAX_BUFFER_SIZE = 65536;
// Web Audio always renders a fixed 128-frame quantum; a single block can
// never expose more samples than that at once.
const RENDER_QUANTUM = 128;

const sanitizeBufferSize = (bufferSize: number) => {
  if (!Number.isFinite(bufferSize)) return undefined;
  return Math.round(
    Math.min(MAX_BUFFER_SIZE, Math.max(MIN_BUFFER_SIZE, bufferSize))
  );
};

class PinkNoiseWorklet extends AudioWorkletProcessor {
  worklet: PinkNoiseModule | null = null;
  bufferSize = 4096;

  constructor() {
    super();

    this.port.onmessage = (event) => this.onmessage(event.data);
  }

  onmessage = (
    event:
      | AudioWorkletInitWasmEvent
      | PinkNoiseEventInitModule
      | PinkNoiseEventSetBufferSize
  ) => {
    // Handle loading WASM module
    initWasm(event as AudioWorkletInitWasmEvent, init, this.port);

    if (event.type === "init-module") {
      this.bufferSize = sanitizeBufferSize(event.data.bufferSize) ?? this.bufferSize;
      this.worklet = PinkNoiseModule.new(this.bufferSize);
    }

    if (event.type === "set-buffer-size") {
      const next = sanitizeBufferSize(event.data);
      if (next === undefined) return;
      this.bufferSize = next;
      // Forward to the running module so the very next block is generated at
      // the new length, keeping the filter state continuous.
      this.worklet?.set_buffer_size(this.bufferSize);
    }
  };

  process(_: Float32Array[][], outputs: Float32Array[][]) {
    // Check if we have worklet initialized
    if (this.worklet == null) return true;

    let processing: Float32Array | undefined;
    try {
      // Process samples using Rust WASM module
      processing = this.worklet.process();
    } catch (e) {
      console.log("processing error", e);
    }

    if (!processing) return true;

    const blockLength = outputs[0]?.[0]?.length ?? RENDER_QUANTUM;
    // Never write more samples than the render block actually holds, and
    // generate no more than the quantum in a single block. This keeps the
    // output length consistent with the configured buffer size (capped at
    // the quantum) and prevents out-of-bounds writes on parameter changes.
    const framesToWrite = Math.min(
      processing.length,
      blockLength,
      RENDER_QUANTUM
    );

    // Fill every output channel so no channel is left silent.
    outputs.forEach((channels) => {
      channels.forEach((output) => {
        for (let index = 0; index < framesToWrite; index++) {
          output[index] = processing![index];
        }
        // A buffer shorter than the render quantum leaves the tail as silence.
        for (let index = framesToWrite; index < output.length; index++) {
          output[index] = 0;
        }
      });
    });

    return true;
  }
}

registerProcessor("clawdio-pink-noise", PinkNoiseWorklet);
