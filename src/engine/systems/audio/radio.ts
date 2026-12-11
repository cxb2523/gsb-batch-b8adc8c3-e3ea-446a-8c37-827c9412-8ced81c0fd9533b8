import { createAppVoice } from '../../../i18n/voice';
import { fxClamp } from '../fx-synth';
import {
  normalizeRadioMode,
  type RadioDsp,
  type RadioMood,
  type RadioVoiceMode,
} from '../radio-dsp';
import type { AudioEvent } from './types';

export interface RadioController {
  handleRadioLine: (ev: AudioEvent, isPaused: boolean) => void;
  handleGameState: (state: unknown) => void;
  setVoice: (mode: RadioVoiceMode | boolean) => void;
  playRadioClip: (buffer: AudioBuffer, mood?: RadioMood) => void;
  flushHeldOnResume: () => void;
}

const RADIO_QUEUE_MAX = 2;

const asRadioMood = (value: unknown): RadioMood =>
  value === 'briefing' || value === 'tactical' || value === 'urgent' || value === 'fatal'
    ? value
    : 'tactical';

export function createRadioController(
  radioDsp: RadioDsp,
  getVolume: () => number,
): RadioController {
  const radioVoice = createAppVoice();
  let radioMode: RadioVoiceMode = 'signal';
  let radioPending = 0;
  let radioHeldWhilePaused: { text: string; fallbackText?: string; mood: RadioMood }[] = [];

  const speakRadio = (text: string, fallbackText?: string, mood: RadioMood = 'tactical'): void => {
    if (radioMode === 'off' || radioPending >= RADIO_QUEUE_MAX) {
      return;
    }
    radioPending += 1;
    if (radioMode === 'signal' || !radioVoice.supported) {
      radioDsp.playSignal(text, mood, (): void => {
        radioPending = Math.max(0, radioPending - 1);
      });
      return;
    }
    radioDsp.beginExternal(mood);
    radioVoice.speak(text, {
      queue: true,
      mood,
      volume: fxClamp(getVolume(), 0, 1),
      ...(fallbackText !== undefined ? { fallbackText } : {}),
      onEnd: (): void => {
        radioPending = Math.max(0, radioPending - 1);
        radioDsp.endExternal(mood);
      },
    });
  };

  const stopRadio = (): void => {
    radioVoice.cancel();
    radioDsp.cancel();
    radioPending = 0;
    radioHeldWhilePaused = [];
  };

  return {
    handleRadioLine(ev: AudioEvent, isPaused: boolean): void {
      const text = typeof ev.text === 'string' ? ev.text : '';
      const fallbackText = typeof ev.fallbackText === 'string' ? ev.fallbackText : undefined;
      const mood = asRadioMood(ev.mood);
      if (radioMode === 'off' || !text) {
        return;
      }
      if (isPaused) {
        radioHeldWhilePaused = [
          ...radioHeldWhilePaused,
          { text, mood, ...(fallbackText !== undefined ? { fallbackText } : {}) },
        ].slice(-RADIO_QUEUE_MAX);
        return;
      }
      speakRadio(text, fallbackText, mood);
    },
    handleGameState(state: unknown): void {
      if (state === 'paused') {
        radioVoice.cancel();
        radioDsp.cancel();
        radioPending = 0;
      } else if (state === 'title' || state === 'dead' || state === 'intro') {
        stopRadio();
      }
    },
    setVoice(mode: RadioVoiceMode | boolean): void {
      radioMode = normalizeRadioMode(mode);
      if (radioMode === 'off') {
        stopRadio();
      }
    },
    playRadioClip(buffer: AudioBuffer, mood: RadioMood = 'tactical'): void {
      if (radioMode !== 'off') {
        radioDsp.playClip(buffer, mood);
      }
    },
    flushHeldOnResume(): void {
      if (radioMode === 'off') {
        return;
      }
      const held = radioHeldWhilePaused;
      radioHeldWhilePaused = [];
      for (const line of held) {
        speakRadio(line.text, line.fallbackText, line.mood);
      }
    },
  };
}
