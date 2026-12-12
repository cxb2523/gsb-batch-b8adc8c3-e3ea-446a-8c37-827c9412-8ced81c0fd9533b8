import BitcrusherWorklet from "@/workers/bitcrusher.ts?worker&url";
import "clawdio-bitcrusher/clawdio_bitcrusher_bg.wasm?no-inline";
import BitcrusherWasmPath from "clawdio-bitcrusher/clawdio_bitcrusher_bg.wasm?url&no-inline";
import { CustomAudioWorkletNode } from "./types";
import { assertNode, createWorkletNode } from "./utils";

export type BitcrusherNode = CustomAudioWorkletNode & {
  setBits: (newBits: number) => void;
  setNormfreq: (newFreq: number) => void;
};

/**
 * Creates a Bitcrusher audio worklet node and initializes it's WASM module.
 * Returns the AudioWorkletNode and helpful setter functions for parameters
 * @returns BitcrusherNode
 */
const createBitcrusherNode = async (
  audioCtx: AudioContext,
  bits = 4,
  normfreq = 0.1
) => {
  let nodeRef: AudioWorkletNode | null = null;

  // Setter functions to communicate with worklet params.
  // Values are clamped here as well as inside the worklet/Rust module so the
  // main thread never posts an invalid parameter.
  const setBits = (newBits: number) => {
    if (!nodeRef || !Number.isFinite(newBits)) return;
    const clamped = Math.round(Math.min(32, Math.max(1, newBits)));
    nodeRef.port.postMessage({ type: "set-bits", data: clamped });
  };

  const setNormfreq = (newFreq: number) => {
    if (!nodeRef || !Number.isFinite(newFreq)) return;
    const clamped = Math.min(1, Math.max(0, newFreq));
    nodeRef.port.postMessage({ type: "set-normfreq", data: clamped });
  };

  // Create the node and return it
  nodeRef = await createWorkletNode(
    audioCtx,
    BitcrusherWasmPath,
    BitcrusherWorklet,
    "clawdio-bitcrusher",
    {
      bits,
      normfreq,
    }
  );

  assertNode(nodeRef, "Bitcrusher");

  return {
    node: nodeRef,
    setBits,
    setNormfreq,
  } as BitcrusherNode;
};

export default createBitcrusherNode;
