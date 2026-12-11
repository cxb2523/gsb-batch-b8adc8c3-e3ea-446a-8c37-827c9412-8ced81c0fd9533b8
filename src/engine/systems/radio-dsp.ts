/**
 * Tactical Web Audio radio DSP channel & procedural encrypted comms synthesizer.
 *
 * Provides a realistic military radio bus (`320 Hz HPF → 2.95 kHz LPF → 1.55 kHz presence →
 * soft WaveShaper saturation → DynamicsCompressor`) shared by:
 *   1. Procedural encrypted tactical comms (`playSignal`, 0 KB assets, consistent across 8 locales);
 *   2. Live carrier noise bed + PTT open/close + thunder/hit EMI crackle for enhanced browser TTS;
 *   3. Future pre-recorded `.opus` voice clips (`playClip(AudioBuffer)`) with zero architecture change.
 */
import { log } from '../core/log';

export type RadioVoiceMode = 'signal' | 'voice' | 'off';
export type RadioMood = 'briefing' | 'tactical' | 'urgent' | 'fatal';

export interface RadioProsody {
  rate: number;
  pitch: number;
  volumeScale: number;
}

export interface SignalPulse {
  offsetSec: number;
  durSec: number;
  /** Low chest-resonance carrier (Hz). */
  chestHz: number;
  /** Mid vocal-formant bandpass center (Hz). */
  formantHz: number;
  /** Pulse amplitude (0..1). */
  amp: number;
}

export interface SignalCadence {
  pulses: SignalPulse[];
  totalSec: number;
}

export interface RadioDsp {
  /** Whether a radio transmission (signal, clip, or TTS carrier) is currently active. */
  isActive(): boolean;
  /** Play procedural encrypted tactical comms paced to `text` and `mood`. */
  playSignal(text: string, mood?: RadioMood, onEnd?: () => void): void;
  /** Route a decoded AudioBuffer through the full 320Hz–2.95kHz radio distortion & carrier chain. */
  playClip(buffer: AudioBuffer, mood?: RadioMood, onEnd?: () => void): void;
  /** Open/close live carrier bed + PTT cue around an external speech utterance (browser TTS). */
  beginExternal(mood?: RadioMood): void;
  endExternal(mood?: RadioMood): void;
  /** Inject a short EMI static crackle burst (e.g., lightning strike or incoming hit). */
  pulseInterference(strength?: number): void;
  /** Stop active signal/clip/carrier immediately. */
  cancel(): void;
}

/** Normalize persisted settings (`signal` | `voice` | `off` or legacy boolean). */
export function normalizeRadioMode(value: unknown): RadioVoiceMode {
  if (value === 'signal' || value === 'voice' || value === 'off') {
    return value;
  }
  if (value === false) {
    return 'off';
  }
  return 'signal';
}

/** Calibrated speech prosody per mood; keeps neural voices natural instead of crushed at 0.82 pitch. */
export function prosodyForMood(mood: RadioMood = 'tactical', isNeural = true): RadioProsody {
  const basePitch = isNeural ? 0.97 : 0.92;
  switch (mood) {
    case 'briefing':
      return { rate: 0.98, pitch: basePitch - 0.01, volumeScale: 0.96 };
    case 'urgent':
      return { rate: 1.12, pitch: Math.min(1.04, basePitch + 0.04), volumeScale: 1.0 };
    case 'fatal':
      return { rate: 0.89, pitch: basePitch - 0.06, volumeScale: 0.88 };
    default:
      return { rate: 1.04, pitch: basePitch, volumeScale: 0.96 };
  }
}

/**
 * Derive a realistic spoken-cadence pulse sequence from localized text & mood.
 * Splits clauses on punctuation (`. ! ? , ; — …` and CJK equivalents) so encrypted comms
 * breathe and pause naturally alongside the HUD subtitle typewriter.
 */
export function buildSignalCadence(text: string, mood: RadioMood = 'tactical'): SignalCadence {
  const trimmed = text.trim();
  if (!trimmed) {
    return { pulses: [], totalSec: 0 };
  }
  const rate = mood === 'urgent' ? 1.2 : mood === 'fatal' ? 0.8 : mood === 'briefing' ? 0.96 : 1.05;
  const baseChest = mood === 'urgent' ? 195 : mood === 'fatal' ? 142 : 168;

  // Split into spoken phrases on punctuation boundaries.
  const clauses = trimmed
    .split(/[.,!?;:—–\-。！？，、；]+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
  const safeClauses = clauses.length > 0 ? clauses : [trimmed];

  const pulses: SignalPulse[] = [];
  let t = 0.07; // brief gap after PTT click
  let seed = 0;
  for (let i = 0; i < trimmed.length; i += 1) {
    seed = (seed * 31 + trimmed.charCodeAt(i)) >>> 0;
  }
  const nextRand = (): number => {
    seed = (seed * 1_664_525 + 1_013_904_223) >>> 0;
    return seed / 4_294_967_296;
  };

  for (let c = 0; c < safeClauses.length; c += 1) {
    const clause = safeClauses[c]!;
    // Estimate syllable count across Latin and CJK/Arabic scripts; clamp so long lines stay crisp.
    const cjkChars = (clause.match(/[\u3040-\u9fff\uac00-\ud7af]/g) ?? []).length;
    const nonCjkWords = clause
      .replace(/[\u3040-\u9fff\uac00-\ud7af]/g, ' ')
      .trim()
      .split(/\s+/)
      .filter(Boolean).length;
    const rawSyllables = Math.round(cjkChars * 0.55 + nonCjkWords * 1.15);
    const count = Math.max(2, Math.min(7, rawSyllables));

    for (let s = 0; s < count; s += 1) {
      const frac = count > 1 ? s / (count - 1) : 0;
      const dur = (0.068 + nextRand() * 0.052) / rate;
      // Subtle downward intonation at the end of a clause (realistic declarative military cadence).
      const contour = mood === 'urgent' ? 1 + 0.08 * (1 - frac) : 1 - 0.1 * frac;
      const chestHz = baseChest * contour * (0.94 + nextRand() * 0.12);
      const formantHz = (860 + nextRand() * 780) * (mood === 'urgent' ? 1.1 : 1);
      const amp = (0.62 + nextRand() * 0.32) * (mood === 'fatal' ? 1 - 0.35 * frac : 1);
      pulses.push({ offsetSec: t, durSec: dur, chestHz, formantHz, amp });
      t += dur + (0.028 + nextRand() * 0.028) / rate;
    }
    if (c < safeClauses.length - 1) {
      t += (0.14 + nextRand() * 0.07) / rate;
    }
  }

  // Cap total transmission length so gameplay comms stay punchy and never linger awkwardly.
  const maxDur = mood === 'briefing' ? 2.5 : mood === 'fatal' ? 2.1 : 1.75;
  if (t > maxDur && pulses.length > 0) {
    const scale = maxDur / t;
    for (const p of pulses) {
      p.offsetSec *= scale;
      p.durSec *= scale;
    }
    t = maxDur;
  }

  return { pulses, totalSec: t + 0.12 };
}

/** Asymmetric soft radio saturation curve (mild warm grit without harsh digital clipping). */
function makeRadioDriveCurve(amount = 2.6): Float32Array<ArrayBuffer> {
  const n = 256;
  const curve = new Float32Array(new ArrayBuffer(n * 4));
  for (let i = 0; i < n; i += 1) {
    const x = (i / (n - 1)) * 2 - 1;
    curve[i] = Math.tanh(x * amount + 0.08 * x * x) / Math.tanh(amount);
  }
  return curve;
}

/** Build a short 1.5s mono noise buffer with warm pink-ish tilt for radio carrier static. */
function makeCarrierNoiseBuffer(ctx: BaseAudioContext, rand: () => number): AudioBuffer {
  const sr = ctx.sampleRate || 44_100;
  const len = Math.max(1024, Math.floor(sr * 1.5));
  const buf = ctx.createBuffer(1, len, sr);
  const data = buf.getChannelData(0);
  let b0 = 0,
    b1 = 0,
    b2 = 0;
  for (let i = 0; i < len; i += 1) {
    const white = rand() * 2 - 1;
    b0 = 0.997 * b0 + white * 0.029;
    b1 = 0.985 * b1 + white * 0.032;
    b2 = 0.95 * b2 + white * 0.048;
    // Mix warm pink bed with crisp VHF hiss + occasional tiny impulse crackle
    const crackle = rand() > 0.9985 ? (rand() * 2 - 1) * 0.65 : 0;
    data[i] = Math.max(-1, Math.min(1, (b0 + b1 + b2) * 1.4 + white * 0.18 + crackle));
  }
  return buf;
}

export function createRadioDsp(
  audioCtx: BaseAudioContext,
  destination: AudioNode,
  rand: () => number = Math.random,
): RadioDsp {
  // ---- Radio Filter Chain (shared by encrypted signals AND future pre-recorded clips) ----
  const voiceIn = audioCtx.createGain();
  const hpf = audioCtx.createBiquadFilter();
  hpf.type = 'highpass';
  hpf.frequency.value = 320;
  if (hpf.Q) hpf.Q.value = 0.8;

  const lpf = audioCtx.createBiquadFilter();
  lpf.type = 'lowpass';
  lpf.frequency.value = 2950;
  if (lpf.Q) lpf.Q.value = 0.9;

  const presence = audioCtx.createBiquadFilter();
  presence.type = 'peaking';
  presence.frequency.value = 1550;
  if (presence.Q) presence.Q.value = 1.1;
  if (presence.gain) presence.gain.value = 4.5;

  const shaper =
    typeof audioCtx.createWaveShaper === 'function' ? audioCtx.createWaveShaper() : null;
  if (shaper) {
    shaper.curve = makeRadioDriveCurve(2.4);
    shaper.oversample = '2x';
  }

  const radioBus = audioCtx.createGain();
  radioBus.gain.value = 0.85;

  voiceIn.connect(hpf);
  hpf.connect(lpf);
  lpf.connect(presence);
  if (shaper) {
    presence.connect(shaper);
    shaper.connect(radioBus);
  } else {
    presence.connect(radioBus);
  }
  radioBus.connect(destination);

  // ---- Carrier Noise Buffer & State ----
  const noiseBuffer = makeCarrierNoiseBuffer(audioCtx, rand);
  let carrierSrc: AudioBufferSourceNode | null = null;
  let carrierGain: GainNode | null = null;
  let activeCount = 0;
  let activeNodes: AudioNode[] = [];
  let finishTimer: ReturnType<typeof setTimeout> | null = null;

  const startCarrier = (mood: RadioMood): void => {
    const now = audioCtx.currentTime;
    try {
      if (!carrierSrc || !carrierGain) {
        const src = audioCtx.createBufferSource();
        src.buffer = noiseBuffer;
        src.loop = true;
        const g = audioCtx.createGain();
        g.gain.setValueAtTime(0.0001, now);
        src.connect(g);
        g.connect(voiceIn);
        src.start(now, rand() * 1.1);
        carrierSrc = src;
        carrierGain = g;
      }
      const level =
        mood === 'fatal' ? 0.14 : mood === 'urgent' ? 0.11 : mood === 'briefing' ? 0.065 : 0.08;
      carrierGain.gain.cancelScheduledValues(now);
      carrierGain.gain.setTargetAtTime(level, now, 0.025);
    } catch {
      // Web Audio throws once the node is stopped or the context closed; the carrier is best-effort
    }
  };

  const stopCarrier = (): void => {
    if (!carrierSrc || !carrierGain) return;
    const now = audioCtx.currentTime;
    const src = carrierSrc;
    const g = carrierGain;
    carrierSrc = null;
    carrierGain = null;
    try {
      g.gain.cancelScheduledValues(now);
      g.gain.setTargetAtTime(0.0001, now, 0.03);
      src.stop(now + 0.12);
    } catch {
      // scheduling calls throw on a bad time or a source not yet started; the fade-out is best-effort
    }
  };

  /** Crisp PTT key-up / squelch-tail sound routed through the radio bus. */
  const playPtt = (open: boolean, mood: RadioMood, when = audioCtx.currentTime): void => {
    try {
      // Short filtered noise burst (mic switch click / squelch hiss tail)
      const nSrc = audioCtx.createBufferSource();
      nSrc.buffer = noiseBuffer;
      const bp = audioCtx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(open ? 2100 : 1850, when);
      if (!open) {
        bp.frequency.exponentialRampToValueAtTime(620, when + 0.095);
      }
      bp.Q.value = open ? 2.2 : 1.4;
      const nGain = audioCtx.createGain();
      const dur = open ? 0.042 : mood === 'fatal' ? 0.19 : 0.11;
      nGain.gain.setValueAtTime(0.0001, when);
      nGain.gain.linearRampToValueAtTime(open ? 0.24 : 0.28, when + 0.006);
      nGain.gain.exponentialRampToValueAtTime(0.0001, when + dur);
      nSrc.connect(bp);
      bp.connect(nGain);
      nGain.connect(voiceIn);
      nSrc.start(when, rand() * 0.9);
      nSrc.stop(when + dur + 0.02);

      // Subtle tactical chirp tone on open (urgent double-beep, briefing calm pip)
      if (open && mood !== 'fatal') {
        const osc = audioCtx.createOscillator();
        const og = audioCtx.createGain();
        osc.type = 'sine';
        const f0 = mood === 'urgent' ? 1480 : mood === 'briefing' ? 980 : 1180;
        osc.frequency.setValueAtTime(f0, when);
        if (mood === 'urgent') {
          osc.frequency.setValueAtTime(1760, when + 0.032);
        }
        const tDur = mood === 'urgent' ? 0.068 : 0.036;
        og.gain.setValueAtTime(0.0001, when);
        og.gain.linearRampToValueAtTime(0.085, when + 0.004);
        og.gain.exponentialRampToValueAtTime(0.0001, when + tDur);
        osc.connect(og);
        og.connect(voiceIn);
        osc.start(when);
        osc.stop(when + tDur + 0.01);
      }
    } catch (error) {
      log.errorOnce('radio: squelch tones', error);
    }
  };

  const stopTransientNodes = (): void => {
    if (finishTimer !== null) {
      clearTimeout(finishTimer);
      finishTimer = null;
    }
    for (const n of activeNodes) {
      try {
        if ('stop' in n && typeof (n as AudioScheduledSourceNode).stop === 'function') {
          (n as AudioScheduledSourceNode).stop();
        }
        n.disconnect();
      } catch {
        // stop() throws on a source never started; teardown is best-effort
      }
    }
    activeNodes = [];
  };

  const cancel = (): void => {
    stopTransientNodes();
    activeCount = 0;
    stopCarrier();
  };

  const pulseInterference = (strength = 0.7): void => {
    if (activeCount <= 0) return;
    const now = audioCtx.currentTime;
    const amt = Math.max(0.15, Math.min(1, strength));
    try {
      const src = audioCtx.createBufferSource();
      src.buffer = noiseBuffer;
      const bp = audioCtx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(1200 + rand() * 1400, now);
      bp.Q.value = 1.6;
      const g = audioCtx.createGain();
      const dur = 0.06 + amt * 0.09;
      g.gain.setValueAtTime(0.0001, now);
      g.gain.linearRampToValueAtTime(0.32 * amt, now + 0.008);
      g.gain.exponentialRampToValueAtTime(0.0001, now + dur);
      src.connect(bp);
      bp.connect(g);
      g.connect(voiceIn);
      src.start(now, rand() * 0.8);
      src.stop(now + dur + 0.02);
    } catch (error) {
      log.errorOnce('radio: static burst', error);
    }
  };

  const playSignal = (text: string, mood: RadioMood = 'tactical', onEnd?: () => void): void => {
    stopTransientNodes();
    const cadence = buildSignalCadence(text, mood);
    if (cadence.pulses.length === 0) {
      onEnd?.();
      return;
    }
    const now = audioCtx.currentTime;
    activeCount = 1;
    startCarrier(mood);
    playPtt(true, mood, now);

    // Synthesize band-limited vocal-formant encrypted comms syllables.
    for (const pulse of cadence.pulses) {
      const t0 = now + pulse.offsetSec;
      const t1 = t0 + pulse.durSec;
      try {
        // 1) Low chest-resonance saw/triangle formant (adds human vocal body without sounding like music)
        const osc = audioCtx.createOscillator();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(pulse.chestHz, t0);
        osc.frequency.linearRampToValueAtTime(pulse.chestHz * 0.93, t1);

        const formant = audioCtx.createBiquadFilter();
        formant.type = 'bandpass';
        formant.frequency.setValueAtTime(pulse.formantHz, t0);
        formant.frequency.linearRampToValueAtTime(pulse.formantHz * 0.86, t1);
        formant.Q.value = 3.2;

        const env = audioCtx.createGain();
        env.gain.setValueAtTime(0.0001, t0);
        env.gain.linearRampToValueAtTime(
          0.18 * pulse.amp,
          t0 + Math.min(0.014, pulse.durSec * 0.3),
        );
        env.gain.exponentialRampToValueAtTime(0.0001, t1);

        osc.connect(formant);
        formant.connect(env);
        env.connect(voiceIn);
        osc.start(t0);
        osc.stop(t1 + 0.015);
        activeNodes.push(osc, formant, env);

        // 2) Breathy consonant/fricative filtered noise burst fused into the same syllable
        const nSrc = audioCtx.createBufferSource();
        nSrc.buffer = noiseBuffer;
        const nBp = audioCtx.createBiquadFilter();
        nBp.type = 'bandpass';
        nBp.frequency.setValueAtTime(pulse.formantHz * 1.25, t0);
        nBp.Q.value = 2.4;
        const nEnv = audioCtx.createGain();
        nEnv.gain.setValueAtTime(0.0001, t0);
        nEnv.gain.linearRampToValueAtTime(
          0.13 * pulse.amp,
          t0 + Math.min(0.012, pulse.durSec * 0.25),
        );
        nEnv.gain.exponentialRampToValueAtTime(0.0001, t1);

        nSrc.connect(nBp);
        nBp.connect(nEnv);
        nEnv.connect(voiceIn);
        nSrc.start(t0, rand() * 0.9);
        nSrc.stop(t1 + 0.015);
        activeNodes.push(nSrc, nBp, nEnv);
      } catch (error) {
        log.errorOnce('radio: syllable noise', error);
      }
    }

    const closeAt = now + cadence.totalSec;
    playPtt(false, mood, closeAt);
    finishTimer = setTimeout(
      () => {
        finishTimer = null;
        activeNodes = [];
        activeCount = 0;
        stopCarrier();
        onEnd?.();
      },
      Math.ceil((cadence.totalSec + 0.14) * 1000),
    );
  };

  const playClip = (
    buffer: AudioBuffer,
    mood: RadioMood = 'tactical',
    onEnd?: () => void,
  ): void => {
    stopTransientNodes();
    const now = audioCtx.currentTime;
    activeCount = 1;
    startCarrier(mood);
    playPtt(true, mood, now);

    try {
      const src = audioCtx.createBufferSource();
      src.buffer = buffer;
      src.connect(voiceIn);
      const startAt = now + 0.055;
      src.start(startAt);
      activeNodes.push(src);

      const dur = Math.max(0.1, buffer.duration);
      playPtt(false, mood, startAt + dur);
      src.onended = () => {
        activeNodes = [];
        activeCount = 0;
        stopCarrier();
        onEnd?.();
      };
    } catch {
      activeCount = 0;
      stopCarrier();
      onEnd?.();
    }
  };

  const beginExternal = (mood: RadioMood = 'tactical'): void => {
    activeCount += 1;
    startCarrier(mood);
    playPtt(true, mood);
  };

  const endExternal = (mood: RadioMood = 'tactical'): void => {
    playPtt(false, mood);
    activeCount = Math.max(0, activeCount - 1);
    if (activeCount === 0) {
      stopCarrier();
    }
  };

  return {
    isActive: () => activeCount > 0,
    playSignal,
    playClip,
    beginExternal,
    endExternal,
    pulseInterference,
    cancel,
  };
}
