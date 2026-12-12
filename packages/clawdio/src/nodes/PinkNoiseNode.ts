import PinkNoiseWorklet from "@/workers/pink-noise.ts?worker&url";
import "clawdio-pink-noise/clawdio_pink_noise_bg.wasm?no-inline";
import PinkNoiseWasmPath from "clawdio-pink-noise/clawdio_pink_noise_bg.wasm?url&no-inline";
import { CustomAudioWorkletNode } from "./types";
import { assertNode, createWorkletNode } from "./utils";

export type PinkNoiseNode = CustomAudioWorkletNode & {
  setBufferSize: (bufferSize: number) => void;
};

const MIN_BUFFER_SIZE = 1;
const MAX_BUFFER_SIZE = 65536;

/**
 * Creates a PinkNoise audio worklet node and initializes it's WASM module.
 * Returns the AudioWorkletNode and helpful setter functions for parameters
 * @returns PinkNoiseNode
 */
const createPinkNoiseNode = async (
  audioCtx: AudioContext,
  bufferSize = 4096
) => {
  let nodeRef: AudioWorkletNode | null = null;

  // Setter functions to communicate with worklet params
  const setBufferSize = (newBufferSize: number) => {
    if (!nodeRef) return;
    if (!Number.isFinite(newBufferSize)) return;
    const clamped = Math.round(
      Math.min(
        MAX_BUFFER_SIZE,
        Math.max(MIN_BUFFER_SIZE, newBufferSize)
      )
    );
    nodeRef.port.postMessage({ type: "set-buffer-size", data: clamped });
  };

  // Create the node and return it
  nodeRef = await createWorkletNode(
    audioCtx,
    PinkNoiseWasmPath,
    PinkNoiseWorklet,
    "clawdio-pink-noise",
    {
      bufferSize,
    }
  );

  assertNode(nodeRef, "PinkNoise");

  return {
    node: nodeRef,
    setBufferSize,
  } as PinkNoiseNode;
};

export default createPinkNoiseNode;
