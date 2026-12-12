import { useEffect, useRef, useState } from 'react';
import { SSTVDecoder, DecoderStats, DecoderState } from '@/lib/sstv/decoder';
import { SSTV_MODES, SAMPLE_RATE } from '@/lib/sstv/constants';

export type SSTVMode = keyof typeof SSTV_MODES;

export interface AudioProcessorState {
  isRecording: boolean;
  isSupported: boolean;
  error: string | null;
  stats: DecoderStats | null;
}

export function useAudioProcessor(mode: SSTVMode = 'ROBOT36') {
  const [state, setState] = useState<AudioProcessorState>({
    isRecording: false,
    isSupported: false,
    error: null,
    stats: null,
  });

  const audioContextRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const sourceNodeRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const silentGainRef = useRef<GainNode | null>(null);
  const decoderRef = useRef<SSTVDecoder | null>(null);
  const animationFrameRef = useRef<number | null>(null);
  const processorNodeRef = useRef<ScriptProcessorNode | null>(null);
  // Sample rate of the current (or most recent) audio context. Kept after
  // stop so a mode switch while stopped can still rebuild the decoder.
  const sampleRateRef = useRef<number | null>(null);
  // Always-current mode, read by async code (startRecording, audio callbacks)
  const modeRef = useRef<SSTVMode>(mode);
  // Guards against overlapping startRecording() calls (e.g. double clicks)
  const startingRef = useRef(false);

  // Check browser support on mount
  useEffect(() => {
    const checkSupport = () => {
      const hasAudioContext = typeof window !== 'undefined' && 'AudioContext' in window;
      const hasMediaDevices = typeof navigator !== 'undefined' &&
                              navigator.mediaDevices &&
                              typeof navigator.mediaDevices.getUserMedia === 'function';

      setState(prev => ({
        ...prev,
        isSupported: hasAudioContext && hasMediaDevices
      }));
    };

    checkSupport();
  }, []);

  /**
   * Release every audio resource acquired by startRecording.
   * Idempotent — safe to call multiple times and from error paths, so
   * repeated start/stop cycles never accumulate nodes, streams or contexts.
   */
  const releaseAudioResources = () => {
    // Detach the audio callback first so no further samples are processed
    if (processorNodeRef.current) {
      processorNodeRef.current.onaudioprocess = null;
      processorNodeRef.current.disconnect();
      processorNodeRef.current = null;
    }

    if (animationFrameRef.current !== null) {
      cancelAnimationFrame(animationFrameRef.current);
      animationFrameRef.current = null;
    }

    if (sourceNodeRef.current) {
      sourceNodeRef.current.disconnect();
      sourceNodeRef.current = null;
    }

    if (silentGainRef.current) {
      silentGainRef.current.disconnect();
      silentGainRef.current = null;
    }

    if (analyserRef.current) {
      analyserRef.current.disconnect();
      analyserRef.current = null;
    }

    if (streamRef.current) {
      streamRef.current.getTracks().forEach(track => track.stop());
      streamRef.current = null;
    }

    if (audioContextRef.current) {
      audioContextRef.current.close().catch(() => {});
      audioContextRef.current = null;
    }
  };

  /**
   * Mode switch: atomically swap the decoder for one configured with the new
   * mode. The new decoder starts with a blank image buffer sized to the new
   * mode, line counter at 0 and totals matching the new mode, so no line from
   * the old mode can ever be written into the new image. If a session is
   * running it keeps running — the next audio callback picks up the new
   * decoder (the swap happens between callbacks on the main thread).
   */
  useEffect(() => {
    if (modeRef.current === mode) return;
    modeRef.current = mode;

    const oldDecoder = decoderRef.current;
    if (!oldDecoder) return; // never started — next startRecording uses modeRef

    const wasDecoding = oldDecoder.getStats().state === DecoderState.DECODING_IMAGE;
    oldDecoder.stop();

    const decoder = new SSTVDecoder(sampleRateRef.current ?? SAMPLE_RATE, mode);
    decoderRef.current = decoder;
    if (wasDecoding) {
      decoder.start();
    }

    // Publish fresh stats immediately so line counter / total lines / progress
    // reflect the new mode from the very next render
    setState(prev => ({ ...prev, stats: decoder.getStats() }));
  }, [mode]);

  const startRecording = async () => {
    // Prevent overlapping starts — a second concurrent start would leak the
    // first stream/AudioContext
    if (startingRef.current || audioContextRef.current || streamRef.current) {
      return;
    }
    startingRef.current = true;

    try {
      // Check support at call time, not from state
      const hasAudioContext = typeof window !== 'undefined' && 'AudioContext' in window;
      const hasMediaDevices = typeof navigator !== 'undefined' &&
                              navigator.mediaDevices &&
                              typeof navigator.mediaDevices.getUserMedia === 'function';

      if (!hasAudioContext || !hasMediaDevices) {
        throw new Error('Web Audio API not supported in this browser');
      }

      // Request microphone access
      // Don't specify sampleRate - let the browser use the hardware's native rate
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false,
        },
      });

      streamRef.current = stream;

      // Create audio context with default sample rate to match MediaStream
      // Firefox requires AudioContext and MediaStream to have the same sample rate
      const audioContext = new AudioContext();
      audioContextRef.current = audioContext;
      sampleRateRef.current = audioContext.sampleRate;

      console.log(`AudioContext created with sample rate: ${audioContext.sampleRate} Hz`);

      // Create audio source from microphone
      const source = audioContext.createMediaStreamSource(stream);
      sourceNodeRef.current = source;

      // Create analyser for visualization
      const analyser = audioContext.createAnalyser();
      analyser.fftSize = 2048;
      analyserRef.current = analyser;

      // Connect source to analyser
      source.connect(analyser);

      // Create a fresh decoder for the current mode BEFORE wiring any audio
      // callback, so no callback can ever observe a missing decoder. A fresh
      // decoder guarantees the new session starts from a clean image buffer
      // and line 1 — nothing from a previous session carries over.
      const decoder = new SSTVDecoder(audioContext.sampleRate, modeRef.current);
      decoderRef.current = decoder;
      decoder.start();

      // Try to use ScriptProcessorNode (deprecated but still works in some browsers)
      // If it fails or is not available, we'll fall back to polling via requestAnimationFrame
      let useScriptProcessor = false;
      try {
        if (typeof audioContext.createScriptProcessor === 'function') {
          const bufferSize = 4096;
          const processor = audioContext.createScriptProcessor(bufferSize, 1, 1);
          processorNodeRef.current = processor;

          processor.onaudioprocess = (event) => {
            // Snapshot the decoder once per callback: a mode switch swaps the
            // reference between callbacks, never in the middle of one
            const activeDecoder = decoderRef.current;
            if (!activeDecoder) return;

            const inputData = event.inputBuffer.getChannelData(0);

            // Process audio with SSTV decoder
            activeDecoder.processSamples(inputData);

            // Update stats with SNR
            const stats = activeDecoder.getStats();
            const snr = calculateSNR();
            setState(prev => ({ ...prev, stats: { ...stats, snr } }));
          };

          analyser.connect(processor);
          processor.connect(audioContext.destination);
          useScriptProcessor = true;
          console.log('Using ScriptProcessorNode for audio processing');
        }
      } catch (e) {
        console.warn('ScriptProcessorNode not available, using polling fallback');
      }

      // Fallback: Use requestAnimationFrame polling for Safari/iOS
      if (!useScriptProcessor) {
        // Create a silent destination to keep the graph active
        const silentGain = audioContext.createGain();
        silentGain.gain.value = 0.001; // Very quiet so we can monitor but not hear it
        silentGainRef.current = silentGain;
        analyser.connect(silentGain);
        silentGain.connect(audioContext.destination);

        // Poll analyser for time domain data
        const pollAudio = () => {
          const activeAnalyser = analyserRef.current;
          const activeDecoder = decoderRef.current;
          if (!activeAnalyser || !activeDecoder) {
            return;
          }

          const bufferLength = activeAnalyser.fftSize;
          const dataArray = new Float32Array(bufferLength);
          activeAnalyser.getFloatTimeDomainData(dataArray);

          // Process audio with SSTV decoder
          activeDecoder.processSamples(dataArray);

          // Update stats with SNR
          const stats = activeDecoder.getStats();
          const snr = calculateSNR();
          setState(prev => ({ ...prev, stats: { ...stats, snr } }));

          // Continue polling
          animationFrameRef.current = requestAnimationFrame(pollAudio);
        };

        console.log('Using requestAnimationFrame polling for audio processing (Safari-compatible)');
        animationFrameRef.current = requestAnimationFrame(pollAudio);
      }

      setState(prev => ({
        ...prev,
        isRecording: true,
        error: null,
        // Fresh stats so total lines / progress match the current mode immediately
        stats: decoder.getStats(),
      }));

    } catch (err) {
      // Release anything that was partially set up so nothing leaks
      releaseAudioResources();
      if (decoderRef.current) {
        decoderRef.current.stop();
      }
      const error = err instanceof Error ? err.message : 'Failed to access microphone';
      setState(prev => ({
        ...prev,
        error,
        isRecording: false,
      }));
    } finally {
      startingRef.current = false;
    }
  };

  const stopRecording = () => {
    // Release all audio resources (stream, context, nodes, callbacks)
    releaseAudioResources();

    // Stop decoding but KEEP the decoder and stats so the decoded image
    // remains visible and can be saved
    if (decoderRef.current) {
      decoderRef.current.stop();
    }

    setState(prev => ({
      ...prev,
      isRecording: false,
      // Keep stats so the decoded image remains visible
    }));
  };

  const resetDecoder = () => {
    const decoder = decoderRef.current;
    if (!decoder) {
      setState(prev => ({ ...prev, stats: null }));
      return;
    }

    decoder.reset();
    if (state.isRecording) {
      decoder.start();
    }

    setState(prev => ({
      ...prev,
      // When recording, publish fresh stats so the UI shows line 1 of the
      // current mode right away; otherwise clear the stats panel
      stats: state.isRecording ? decoder.getStats() : null,
    }));
  };

  const getImageData = (): Uint8ClampedArray | null => {
    return decoderRef.current ? decoderRef.current.getImageData() : null;
  };

  const getDimensions = () => {
    if (decoderRef.current) {
      return decoderRef.current.getDimensions();
    }
    // Return dimensions based on current mode
    const modeConfig = SSTV_MODES[mode];
    return { width: modeConfig.width, height: modeConfig.height };
  };

  const getAnalyser = (): AnalyserNode | null => {
    return analyserRef.current;
  };

  /**
   * Calculate Signal-to-Noise Ratio (SNR) in dB
   * Uses AnalyserNode to measure signal power in SSTV band vs noise floor
   */
  const calculateSNR = (): number | null => {
    const analyser = analyserRef.current;
    const audioContext = audioContextRef.current;
    if (!analyser || !audioContext) return null;

    // Get frequency data
    const bufferLength = analyser.frequencyBinCount;
    const dataArray = new Uint8Array(bufferLength);
    analyser.getByteFrequencyData(dataArray);

    const sampleRate = audioContext.sampleRate;
    const nyquist = sampleRate / 2;

    // SSTV signal band: 1200-2300 Hz (sync to white)
    const signalBandStart = 1200;
    const signalBandEnd = 2300;

    // Noise bands (outside SSTV signal)
    // Lower band: 300-1000 Hz (below SSTV)
    // Upper band: 2500-4000 Hz (above SSTV)
    const noiseBandLow1 = 300;
    const noiseBandLow2 = 1000;
    const noiseBandHigh1 = 2500;
    const noiseBandHigh2 = 4000;

    // Convert frequencies to bin indices
    const freqToBin = (freq: number) => Math.floor((freq / nyquist) * bufferLength);

    const signalBinStart = freqToBin(signalBandStart);
    const signalBinEnd = freqToBin(signalBandEnd);
    const noiseBinLow1 = freqToBin(noiseBandLow1);
    const noiseBinLow2 = freqToBin(noiseBandLow2);
    const noiseBinHigh1 = freqToBin(noiseBandHigh1);
    const noiseBinHigh2 = freqToBin(noiseBandHigh2);

    // Calculate average power in signal band
    let signalPower = 0;
    let signalCount = 0;
    for (let i = signalBinStart; i <= signalBinEnd; i++) {
      // Convert byte value (0-255) to linear power (squaring approximates power)
      signalPower += dataArray[i] * dataArray[i];
      signalCount++;
    }
    signalPower = signalPower / signalCount;

    // Calculate average power in noise bands
    let noisePower = 0;
    let noiseCount = 0;

    // Lower noise band
    for (let i = noiseBinLow1; i <= noiseBinLow2; i++) {
      noisePower += dataArray[i] * dataArray[i];
      noiseCount++;
    }

    // Upper noise band
    for (let i = noiseBinHigh1; i <= noiseBinHigh2; i++) {
      noisePower += dataArray[i] * dataArray[i];
      noiseCount++;
    }

    noisePower = noisePower / noiseCount;

    // Avoid division by zero and log of zero
    if (noisePower < 1) noisePower = 1;
    if (signalPower < 1) signalPower = 1;

    // Calculate SNR in dB: SNR = 10 * log10(signal_power / noise_power)
    const snrDb = 10 * Math.log10(signalPower / noisePower);

    return snrDb;
  };

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      stopRecording();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return {
    state,
    startRecording,
    stopRecording,
    resetDecoder,
    getImageData,
    getDimensions,
    getAnalyser,
  };
}
