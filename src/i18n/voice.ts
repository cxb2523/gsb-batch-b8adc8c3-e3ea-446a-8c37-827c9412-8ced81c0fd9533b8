/**
 * Locale-aware browser TTS for spoken UI lines with quality-ranked voice selection.
 *
 * Ranks available SpeechSynthesis voices to prefer natural/neural voices over legacy
 * concatenative engines while strictly enforcing: preferred locale → English fallback.
 * Never picks a random third language.
 */
import { STORAGE_KEY, type AppLocale, isAppLocale, localeDef, readPersistedLocale } from './locale';

export type VoiceMood = 'briefing' | 'tactical' | 'urgent' | 'fatal';

interface SpeakOptions {
  /** Override locale; defaults to current app locale. */
  locale?: AppLocale;
  /**
   * English (or other) copy used when the preferred locale has no voice pack.
   * Subtitles keep the localized `text`; only the spoken line switches.
   */
  fallbackText?: string;
  /** Situational mood used to calibrate natural pitch/rate when pitch/rate are not explicitly set. */
  mood?: VoiceMood;
  /** Pitch 0–2. Default calibrated by mood & voice quality. */
  pitch?: number;
  /** Rate 0.1–10. Default calibrated by mood. */
  rate?: number;
  /** Volume 0–1. Default 1. */
  volume?: number;
  /** Called once when the utterance ends, is interrupted, or errors. */
  onEnd?: () => void;
  /** When true, queue after the current utterance instead of interrupting. Default interrupts. */
  queue?: boolean;
}

interface AppVoice {
  cancel: () => void;
  speak: (text: string, options?: SpeakOptions) => void;
  supported: boolean;
}

const DEFAULT_VOLUME = 1,
  EMPTY_LENGTH = 0,
  ENGLISH_VOICE = 'en-US',
  NEURAL_RE = /\b(natural|neural|wavenet|studio|enhanced|premium|online|google|siri)\b/i,
  LOW_QUALITY_RE =
    /\b(espeak|compact|eloquence|festival|mbrola|albert|bad news|bahh|bells|boing|bubbles|cellos|trinoids|whisper|zarvox|novelty)\b/i,
  readStoredLocale = (): AppLocale => readPersistedLocale() ?? 'en';

/** Detect whether a SpeechSynthesisVoice is a modern neural/natural engine rather than legacy concatenative TTS. */
export const isNeuralVoice = (voice: Pick<SpeechSynthesisVoice, 'name'> | null): boolean =>
  voice !== null && NEURAL_RE.test(voice.name) && !LOW_QUALITY_RE.test(voice.name);

/**
 * Score a voice candidate for `wanted` BCP-47 tag.
 * Returns `-Infinity` if the voice does not match the wanted language family.
 */
export const scoreVoice = (
  voice: Pick<SpeechSynthesisVoice, 'lang' | 'name'>,
  wanted: string,
): number => {
  const lang = voice.lang.toLowerCase();
  const target = wanted.toLowerCase();
  const prefix = target.slice(0, 2);
  let score = -Infinity;
  if (lang === target) {
    score = 40;
  } else if (lang.startsWith(prefix)) {
    score = 20;
  } else {
    return -Infinity;
  }
  const name = voice.name;
  if (/\b(natural|neural)\b/i.test(name)) score += 50;
  if (/\b(online|enhanced|premium|studio|wavenet)\b/i.test(name)) score += 35;
  if (/\b(google|siri|microsoft)\b/i.test(name)) score += 18;
  if (LOW_QUALITY_RE.test(name)) score -= 60;
  return score;
};

const matchVoice = (
  voices: SpeechSynthesisVoice[],
  wanted: string,
): SpeechSynthesisVoice | null => {
  let best: SpeechSynthesisVoice | null = null;
  let bestScore = -Infinity;
  for (const voice of voices) {
    const score = scoreVoice(voice, wanted);
    if (score > bestScore) {
      bestScore = score;
      best = voice;
    }
  }
  return best;
};

/** Preferred locale voice, else English. Never a random third language. */
const pickVoice = (
  locale: AppLocale,
): { voice: SpeechSynthesisVoice | null; usedFallback: boolean } => {
  if (typeof speechSynthesis === 'undefined') {
    return { voice: null, usedFallback: false };
  }
  const voices = speechSynthesis.getVoices(),
    preferred = matchVoice(voices, localeDef(locale).voice);
  if (preferred !== null) {
    return { voice: preferred, usedFallback: false };
  }
  if (locale === 'en') {
    return { voice: null, usedFallback: false };
  }
  return { voice: matchVoice(voices, ENGLISH_VOICE), usedFallback: true };
};

const defaultProsody = (
  mood: VoiceMood | undefined,
  neural: boolean,
): { pitch: number; rate: number } => {
  const basePitch = neural ? 0.97 : 0.92;
  switch (mood) {
    case 'briefing':
      return { rate: 0.98, pitch: basePitch - 0.01 };
    case 'urgent':
      return { rate: 1.12, pitch: Math.min(1.04, basePitch + 0.04) };
    case 'fatal':
      return { rate: 0.89, pitch: basePitch - 0.06 };
    default:
      return { rate: 1.03, pitch: basePitch };
  }
};

/** Keep a reference until end: Chrome GC's local-only utterances and drops end events. */
const speaking = new Set<SpeechSynthesisUtterance>(),
  createAppVoice = (): AppVoice => {
    const supported = typeof speechSynthesis !== 'undefined',
      cancel = (): void => {
        if (supported) {
          speechSynthesis.cancel();
        }
      },
      speak = (text: string, options: SpeakOptions = {}): void => {
        if (!supported || text.length === EMPTY_LENGTH) {
          return;
        }
        const locale = options.locale ?? readStoredLocale(),
          { voice, usedFallback } = pickVoice(locale),
          spoken =
            usedFallback && options.fallbackText && options.fallbackText.length > EMPTY_LENGTH
              ? options.fallbackText
              : text,
          utterance = new SpeechSynthesisUtterance(spoken),
          prosody = defaultProsody(options.mood, isNeuralVoice(voice));
        utterance.lang = usedFallback ? ENGLISH_VOICE : localeDef(locale).voice;
        utterance.pitch = options.pitch ?? prosody.pitch;
        utterance.rate = options.rate ?? prosody.rate;
        utterance.volume = options.volume ?? DEFAULT_VOLUME;
        if (voice !== null) {
          utterance.voice = voice;
          utterance.lang = voice.lang || utterance.lang;
        }
        speaking.add(utterance);
        let ended = false;
        const finish = (): void => {
          if (!ended) {
            ended = true;
            speaking.delete(utterance);
            options.onEnd?.();
          }
        };
        utterance.addEventListener('end', finish);
        utterance.addEventListener('error', finish);
        if (!options.queue) {
          speechSynthesis.cancel();
        }
        speechSynthesis.speak(utterance);
      };

    if (supported) {
      speechSynthesis.addEventListener('voiceschanged', () => {
        pickVoice(readStoredLocale());
      });
    }

    return { cancel, speak, supported };
  };

export type { AppVoice, SpeakOptions };
export { createAppVoice, isAppLocale, STORAGE_KEY };
