import { useEffect, useRef, useState } from 'react';
import { ModStreamRef } from '../types/ModStream';

export interface AnalyserOptions {
  /** Must be a power of 2 between 32 and 32768. */
  fftSize: number;
  minDecibels?: number;
  maxDecibels?: number;
  smoothingTimeConstant?: number;
}

export type AnalyserDataType = 'frequency' | 'timeDomain';

/**
 * Invoked once per rendered frame with the freshly read analyser buffer.
 * Use this to derive per-frame metrics (e.g. RMS/peak) without depending on
 * the buffer's object identity, since the buffer is reused across frames.
 */
export type AnalyserFrameCallback = (dataArray: Uint8Array) => void;

export interface AnalyserState {
  analyser: AnalyserNode | null;
  /** Reused across frames (no per-frame allocation); zeroed on every (re)connect. */
  dataArray: Uint8Array;
  /** AnalyserNode.frequencyBinCount — 0 while there is no input. */
  bufferLength: number;
  /** Mirrors the live analyser connection as React state so renders never go stale. */
  isActive: boolean;
}

/**
 * Consecutive all-zero (frequency) / flat-center (time-domain) frames after
 * which the upstream signal is treated as disconnected or silent. At ~60fps
 * this is roughly half a second — long enough to ignore brief quiet passages,
 * short enough that a genuinely dead graph is detected promptly.
 */
const SILENCE_FRAMES_BEFORE_RESET = 30;

/**
 * Owns a single AnalyserNode lifecycle for a visualization component.
 *
 * Guarantees:
 * - Input swaps (new node), disconnects (null) and reconnects are detected on
 *   every animation frame. Old data is cleared immediately, so a disconnected
 *   input can never leave its last frame on screen and a reconnected input
 *   never inherits a previous input's data.
 * - Sources that rewire behind a stable node (e.g. a persistent GainNode whose
 *   upstream MediaStreamSource is replaced, as Microphone/MP3Deck do) don't
 *   change node identity. A signal-liveness watchdog therefore also resets the
 *   analyser (clearing its smoothing history and scratch buffer) whenever data
 *   returns after a sustained silence, so recovery is immediate.
 * - Analysis parameters (fftSize / decibel range / smoothing) are applied to
 *   the existing analyser in place — changing them never rebuilds the audio
 *   graph or restarts the animation loop, so they take effect on the next frame.
 * - Exactly one rAF loop and at most one analyser node exist per component;
 *   every previous connection is explicitly torn down before a new one is made,
 *   so rapid switching cannot accumulate nodes or connections.
 */
export function useAudioAnalyser(
  audioContext: AudioContext | null,
  input: ModStreamRef,
  options: AnalyserOptions,
  dataType: AnalyserDataType = 'frequency',
  onFrame?: AnalyserFrameCallback,
): AnalyserState {
  const { fftSize, minDecibels, maxDecibels, smoothingTimeConstant } = options;

  const analyserRef = useRef<AnalyserNode | null>(null);
  const connectedInputRef = useRef<AudioNode | null>(null);
  const frameRef = useRef<number | null>(null);

  // Persistent scratch buffer — allocated only when the bin count changes,
  // never per frame. Zeroed whenever a (re)connection happens.
  const dataArrayRef = useRef<Uint8Array>(new Uint8Array(0));

  const [dataArray, setDataArray] = useState<Uint8Array>(new Uint8Array(0));
  const [bufferLength, setBufferLength] = useState(0);
  const [isActive, setIsActive] = useState(false);
  // Bumped once per animation frame so consumers re-render without copying
  // the (mutable, reused) data array into a new allocation.
  const [, setFrameTick] = useState(0);

  // Latest parameter values, readable from the long-lived rAF closure without
  // restarting the loop when a parameter changes.
  const optionsRef = useRef(options);
  optionsRef.current = options;

  // Latest frame callback, likewise kept in a ref so the loop never restarts.
  const onFrameRef = useRef<AnalyserFrameCallback | undefined>(onFrame);
  onFrameRef.current = onFrame;

  // Liveness watchdog state.
  const silentFrameCountRef = useRef(0);

  const applyOptions = (analyser: AnalyserNode) => {
    const {
      fftSize: size,
      minDecibels: minDb,
      maxDecibels: maxDb,
      smoothingTimeConstant: smoothing,
    } = optionsRef.current;

    let resized = false;
    if (analyser.fftSize !== size) {
      analyser.fftSize = size;
      resized = true;
    }
    if (minDb !== undefined) analyser.minDecibels = minDb;
    if (maxDb !== undefined) analyser.maxDecibels = maxDb;
    if (smoothing !== undefined) analyser.smoothingTimeConstant = smoothing;
    return resized;
  };

  const isSilentFrame = (buffer: Uint8Array): boolean => {
    if (dataType === 'timeDomain') {
      // Silence in time-domain data is a flat line at the 8-bit midpoint 128.
      for (let i = 0; i < buffer.length; i++) {
        if (buffer[i] !== 128) return false;
      }
      return true;
    }
    for (let i = 0; i < buffer.length; i++) {
      if (buffer[i] !== 0) return false;
    }
    return true;
  };

  const teardownConnection = () => {
    const analyser = analyserRef.current;
    const connectedInput = connectedInputRef.current;

    if (analyser && connectedInput) {
      try {
        // Remove the upstream -> analyser edge explicitly. analyser.disconnect()
        // alone only drops the analyser's own outgoing edges, leaving the
        // input node's connection (and the node itself) referenced forever.
        connectedInput.disconnect(analyser);
      } catch {
        // Already disconnected by the upstream node — nothing to undo.
      }
    }
    if (analyser) {
      try {
        analyser.disconnect();
      } catch {
        // Already disconnected.
      }
    }

    analyserRef.current = null;
    connectedInputRef.current = null;
    dataArrayRef.current = new Uint8Array(0);
    silentFrameCountRef.current = 0;
    setBufferLength(0);
    setDataArray(new Uint8Array(0));
    setIsActive(false);
  };

  const establishConnection = (inputNode: AudioNode) => {
    const analyser = audioContext!.createAnalyser();
    applyOptions(analyser);

    // Fresh, zero-filled buffer so the first frames can never contain data
    // left over from a previous input.
    const bins = analyser.frequencyBinCount;
    const buffer = new Uint8Array(bins);
    dataArrayRef.current = buffer;
    silentFrameCountRef.current = 0;

    try {
      inputNode.connect(analyser);
    } catch {
      // The upstream node may have been closed/disconnected between the poll
      // and now — treat this as "no signal" and retry on a later frame.
      try {
        analyser.disconnect();
      } catch {
        // Ignore — nothing was connected.
      }
      dataArrayRef.current = new Uint8Array(0);
      setBufferLength(0);
      setDataArray(new Uint8Array(0));
      setIsActive(false);
      return;
    }

    analyserRef.current = analyser;
    connectedInputRef.current = inputNode;
    setBufferLength(bins);
    setDataArray(buffer);
    setIsActive(true);
  };

  /**
   * Recover from a rewiring that happened behind a stable exposed node: the
   * analyser connection itself is intact, but its internal smoothing state and
   * the scratch buffer still hold the dead input's values. Rebuild just the
   * analyser against the same input node to start from a clean slate.
   */
  const resetAnalyserForSameNode = () => {
    const inputNode = connectedInputRef.current;
    if (!inputNode) return;

    const oldAnalyser = analyserRef.current;
    if (oldAnalyser) {
      try {
        inputNode.disconnect(oldAnalyser);
      } catch {
        // Already disconnected.
      }
      try {
        oldAnalyser.disconnect();
      } catch {
        // Already disconnected.
      }
    }

    const analyser = audioContext!.createAnalyser();
    applyOptions(analyser);

    const bins = analyser.frequencyBinCount;
    const buffer = new Uint8Array(bins);
    dataArrayRef.current = buffer;

    try {
      inputNode.connect(analyser);
    } catch {
      try {
        analyser.disconnect();
      } catch {
        // Ignore.
      }
      analyserRef.current = null;
      dataArrayRef.current = new Uint8Array(0);
      setBufferLength(0);
      setDataArray(new Uint8Array(0));
      setIsActive(false);
      return;
    }

    analyserRef.current = analyser;
    setBufferLength(bins);
    setDataArray(buffer);
    setIsActive(true);
  };

  // One long-lived animation loop. Its dependencies are only the audio context
  // and the input ref object, both stable for the component's lifetime, so
  // parameter changes and input swaps never restart it.
  useEffect(() => {
    if (!audioContext) {
      return;
    }

    const poll = () => {
      const inputNode = input.current?.audioNode ?? null;

      if (inputNode !== connectedInputRef.current) {
        // The exposed input node was replaced, removed (null) or attached.
        // Rebuild the connection from scratch so no stale graph or data survives.
        teardownConnection();
        if (inputNode) {
          establishConnection(inputNode);
        }
      }

      const analyser = analyserRef.current;
      const buffer = dataArrayRef.current;
      if (analyser && buffer.length > 0) {
        if (dataType === 'timeDomain') {
          // Cast: TS 5.7+ DOM typings require Uint8Array<ArrayBuffer>, while
          // the library targets the older Uint8Array<ArrayBufferLike> shape.
          analyser.getByteTimeDomainData(buffer as Uint8Array<ArrayBuffer>);
        } else {
          analyser.getByteFrequencyData(buffer as Uint8Array<ArrayBuffer>);
        }

        // Liveness watchdog: detect rewiring hidden behind a stable node.
        if (isSilentFrame(buffer)) {
          silentFrameCountRef.current += 1;
        } else if (silentFrameCountRef.current >= SILENCE_FRAMES_BEFORE_RESET) {
          // Signal has returned after a sustained silence. The analyser's
          // smoothing still remembers the dead input — rebuild it so the new
          // signal appears immediately instead of fading in over many frames.
          silentFrameCountRef.current = 0;
          resetAnalyserForSameNode();
        } else {
          silentFrameCountRef.current = 0;
        }

        // Let consumers derive per-frame metrics from this frame's data.
        // Runs before the re-render tick so derived state is current.
        onFrameRef.current?.(buffer);

        // Re-render consumers; the buffer itself is reused, so there is no
        // per-frame Uint8Array allocation / GC pressure.
        setFrameTick(tick => tick + 1);
      }

      frameRef.current = requestAnimationFrame(poll);
    };

    frameRef.current = requestAnimationFrame(poll);

    return () => {
      if (frameRef.current !== null) {
        cancelAnimationFrame(frameRef.current);
        frameRef.current = null;
      }
      teardownConnection();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [audioContext, input, dataType]);

  // Apply analysis parameter changes in place. The analyser node, its
  // connection and the rAF loop all stay intact, so new settings take effect
  // on the very next frame without remounting or re-hooking anything.
  useEffect(() => {
    const analyser = analyserRef.current;
    if (!analyser) return;

    const resized = applyOptions(analyser);
    if (resized) {
      const bins = analyser.frequencyBinCount;
      const buffer = new Uint8Array(bins);
      dataArrayRef.current = buffer;
      setBufferLength(bins);
      setDataArray(buffer);
    }
  }, [fftSize, minDecibels, maxDecibels, smoothingTimeConstant]);

  return { analyser: analyserRef.current, dataArray, bufferLength, isActive };
}
