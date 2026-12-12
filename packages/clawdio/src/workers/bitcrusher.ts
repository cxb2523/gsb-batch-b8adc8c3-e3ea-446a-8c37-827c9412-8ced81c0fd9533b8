import init, { BitcrusherModule } from "clawdio-bitcrusher";
import type {
  AudioWorkletEventMessage,
  AudioWorkletInitWasmEvent,
} from "./types";
import { initWasm } from "./utils";

export interface BitcrusherEventInitModule
  extends AudioWorkletEventMessage<BitcrusherOptions> {
  type: "init-module";
  data: BitcrusherOptions;
}

export interface BitcrusherEventSetBits
  extends AudioWorkletEventMessage<number> {
  type: "set-bits";
  data: number;
}
export interface BitcrusherEventSetNormfreq
  extends AudioWorkletEventMessage<number> {
  type: "set-normfreq";
  data: number;
}

export type BitcrusherOptions = {
  bits: number;
  normfreq?: number;
};

// Mirror the bounds enforced inside the Rust module so invalid messages are
// rejected before they ever cross into WASM.
const MIN_BITS = 1;
const MAX_BITS = 32;

const sanitizeBits = (bits: number) => {
  if (!Number.isFinite(bits)) return undefined;
  return Math.round(Math.min(MAX_BITS, Math.max(MIN_BITS, bits)));
};

const sanitizeNormfreq = (normfreq: number) => {
  if (!Number.isFinite(normfreq)) return undefined;
  return Math.min(1, Math.max(0, normfreq));
};

class BitcrusherWorklet extends AudioWorkletProcessor {
  worklet: BitcrusherModule | null = null;
  bits = 4;
  normfreq = 0.1;

  constructor() {
    super();

    this.port.onmessage = (event) => this.onmessage(event.data);
  }

  onmessage = (
    event:
      | AudioWorkletInitWasmEvent
      | BitcrusherEventInitModule
      | BitcrusherEventSetBits
      | BitcrusherEventSetNormfreq
  ) => {
    // Handle loading WASM module
    initWasm(event as AudioWorkletInitWasmEvent, init, this.port);

    if (event.type === "init-module") {
      const { bits } = event.data;
      this.bits = sanitizeBits(bits) ?? this.bits;
      if (event.data.normfreq !== undefined) {
        this.normfreq = sanitizeNormfreq(event.data.normfreq) ?? this.normfreq;
      }
      this.worklet = BitcrusherModule.new(this.bits);
    }

    // Setters for internal properties (since we can't mutate this directly)
    if (event.type === "set-bits") {
      const next = sanitizeBits(event.data);
      if (next === undefined) return;
      this.bits = next;
      // Forward the new bit depth to the running WASM module so the next
      // rendered block immediately uses the new quantization resolution.
      this.worklet?.set_bits(this.bits);
    }
    if (event.type === "set-normfreq") {
      const next = sanitizeNormfreq(event.data);
      if (next === undefined) return;
      // normfreq is read fresh on every process() call below.
      this.normfreq = next;
    }
  };

  process(inputs: Float32Array[][], outputs: Float32Array[][]) {
    // Check if we have worklet initialized
    if (this.worklet == null) return true;

    inputs.forEach((channels, channelIndex) => {
      channels.forEach((inputSamples, sampleIndex) => {
        // We check again since TS insists (and maybe it changes over course of loop?)
        if (this.worklet == null) return true;

        // Process samples using Rust WASM module. normfreq is passed on every
        // block so the latest value is always applied.
        const processing = this.worklet.process(inputSamples, this.normfreq);

        // Make sure you loop through each output value and assign it manually
        // can't just assign a whole array
        processing.forEach(
          (val, index) => (outputs[channelIndex][sampleIndex][index] = val)
        );
      });
    });

    return true;
  }
}

registerProcessor("clawdio-bitcrusher", BitcrusherWorklet);
