import init, { MoogModule } from "clawdio-moog";
import type {
  AudioWorkletEventMessage,
  AudioWorkletInitWasmEvent,
} from "./types";
import { initWasm } from "./utils";

export interface MoogEventInitModule
  extends AudioWorkletEventMessage<MoogOptions> {
  type: "init-module";
  data: MoogOptions;
}

export interface MoogEventSetCutoff extends AudioWorkletEventMessage<number> {
  type: "set-cutoff";
  data: number;
}
export interface MoogEventSetResonance
  extends AudioWorkletEventMessage<number> {
  type: "set-resonance";
  data: number;
}

export type MoogOptions = {
  cutoff: number;
  resonance: number;
};

const sanitizeCutoff = (cutoff: number) => {
  if (!Number.isFinite(cutoff)) return undefined;
  return Math.min(1, Math.max(0, cutoff));
};

const sanitizeResonance = (resonance: number) => {
  if (!Number.isFinite(resonance)) return undefined;
  return Math.min(10, Math.max(0, resonance));
};

class MoogWorklet extends AudioWorkletProcessor {
  worklet: MoogModule | null = null;
  cutoff = 0.065;
  resonance = 3.5;

  constructor() {
    super();

    this.port.onmessage = (event) => this.onmessage(event.data);
  }

  onmessage = (
    event:
      | AudioWorkletInitWasmEvent
      | MoogEventInitModule
      | MoogEventSetCutoff
      | MoogEventSetResonance
  ) => {
    // Handle loading WASM module
    initWasm(event as AudioWorkletInitWasmEvent, init, this.port);

    if (event.type === "init-module") {
      const cutoff = sanitizeCutoff(event.data.cutoff) ?? this.cutoff;
      const resonance = sanitizeResonance(event.data.resonance) ?? this.resonance;
      this.cutoff = cutoff;
      this.resonance = resonance;
      this.worklet = MoogModule.new(cutoff, resonance);
    }

    // Setters for internal properties (since we can't mutate this directly)
    if (event.type === "set-cutoff") {
      const next = sanitizeCutoff(event.data);
      if (next === undefined) return;
      this.cutoff = next;
      // Forward to the running filter so the next rendered block uses the
      // new cutoff immediately while preserving the filter's pole state.
      this.worklet?.set_cutoff(this.cutoff);
    }
    if (event.type === "set-resonance") {
      const next = sanitizeResonance(event.data);
      if (next === undefined) return;
      this.resonance = next;
      this.worklet?.set_resonance(this.resonance);
    }
  };

  process(inputs: Float32Array[][], outputs: Float32Array[][]) {
    // Check if we have worklet initialized
    if (this.worklet == null) return true;

    inputs.forEach((channels, channelIndex) => {
      channels.forEach((inputSamples, sampleIndex) => {
        // We check again since TS insists (and maybe it changes over course of loop?)
        if (this.worklet == null) return true;

        // Process samples using Rust WASM module
        const processing = this.worklet.process(inputSamples);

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

registerProcessor("clawdio-moog", MoogWorklet);
