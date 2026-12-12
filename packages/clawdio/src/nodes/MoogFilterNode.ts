import MoogWorklet from "@/workers/moog.ts?worker&url";
import "clawdio-moog/clawdio_moog_bg.wasm?no-inline";
import MoogWasmPath from "clawdio-moog/clawdio_moog_bg.wasm?url&no-inline";
import { CustomAudioWorkletNode } from "./types";
import { assertNode, createWorkletNode } from "./utils";

export type MoogNode = CustomAudioWorkletNode & {
  setResonance: (resonance: number) => void;
  setCutoff: (cutoff: number) => void;
};

/**
 * Creates a Moog audio worklet node and initializes it's WASM module.
 * Returns the AudioWorkletNode and helpful setter functions for parameters
 * @returns MoogNode
 */
const createMoogNode = async (
  audioCtx: AudioContext,
  cutoff = 0.065,
  resonance = 3.5
) => {
  let nodeRef: AudioWorkletNode | null = null;

  // Setter functions to communicate with worklet params.
  // Values are clamped here as well as inside the worklet/Rust module so the
  // main thread never posts an invalid parameter.
  const setResonance = (newResonance: number) => {
    if (!nodeRef || !Number.isFinite(newResonance)) return;
    const clamped = Math.min(10, Math.max(0, newResonance));
    nodeRef.port.postMessage({ type: "set-resonance", data: clamped });
  };

  const setCutoff = (newCutoff: number) => {
    if (!nodeRef || !Number.isFinite(newCutoff)) return;
    const clamped = Math.min(1, Math.max(0, newCutoff));
    nodeRef.port.postMessage({ type: "set-cutoff", data: clamped });
  };

  // Create the node and return it
  nodeRef = await createWorkletNode(
    audioCtx,
    MoogWasmPath,
    MoogWorklet,
    "clawdio-moog",
    {
      resonance,
      cutoff,
    }
  );

  assertNode(nodeRef, "Moog");

  return {
    node: nodeRef,
    setResonance,
    setCutoff,
  } as MoogNode;
};

export default createMoogNode;
