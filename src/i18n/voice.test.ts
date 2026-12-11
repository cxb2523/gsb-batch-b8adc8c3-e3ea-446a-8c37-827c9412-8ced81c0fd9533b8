import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createAppVoice } from './voice';

type FakeVoice = { lang: string; name: string };

describe('createAppVoice English fallback', () => {
  const spoken: { text: string; lang: string; voiceLang: string | null }[] = [];
  let voices: FakeVoice[] = [];

  beforeEach(() => {
    spoken.length = 0;
    voices = [];
    class FakeUtterance {
      text: string;
      lang = '';
      pitch = 1;
      rate = 1;
      volume = 1;
      voice: FakeVoice | null = null;
      constructor(text: string) {
        this.text = text;
      }
      addEventListener(type: string, fn: () => void): void {
        if (type === 'end') {
          queueMicrotask(fn);
        }
      }
    }
    vi.stubGlobal('SpeechSynthesisUtterance', FakeUtterance);
    vi.stubGlobal('speechSynthesis', {
      getVoices: () => voices,
      cancel: vi.fn(),
      speak: (utterance: FakeUtterance) => {
        spoken.push({
          text: utterance.text,
          lang: utterance.lang,
          voiceLang: utterance.voice?.lang ?? null,
        });
      },
      addEventListener: vi.fn(),
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('uses locale voice when available', () => {
    voices = [
      { lang: 'fa-IR', name: 'Persian' },
      { lang: 'en-US', name: 'English' },
    ];
    createAppVoice().speak('سلام', { locale: 'fa', fallbackText: 'Hello' });
    expect(spoken).toEqual([{ text: 'سلام', lang: 'fa-IR', voiceLang: 'fa-IR' }]);
  });

  it('falls back to English voice and fallbackText when locale pack is missing', () => {
    voices = [{ lang: 'en-US', name: 'English' }];
    createAppVoice().speak('سلام', { locale: 'fa', fallbackText: 'Hello control' });
    expect(spoken).toEqual([{ text: 'Hello control', lang: 'en-US', voiceLang: 'en-US' }]);
  });

  it('keeps localized text when falling back without fallbackText', () => {
    voices = [{ lang: 'en-GB', name: 'British' }];
    createAppVoice().speak('سلام', { locale: 'fa' });
    expect(spoken[0]?.text).toBe('سلام');
    expect(spoken[0]?.lang.toLowerCase().startsWith('en')).toBe(true);
  });

  it('prefers neural/natural voices over legacy compact or novelty voices for the same locale', () => {
    const picked: string[] = [];
    vi.stubGlobal('speechSynthesis', {
      getVoices: () => [
        { lang: 'en-US', name: 'Zarvox' },
        { lang: 'en-US', name: 'Fred Compact' },
        { lang: 'en-US', name: 'Microsoft Guy Online (Natural)' },
        { lang: 'en-US', name: 'Google US English' },
      ],
      cancel: vi.fn(),
      speak: (u: { voice: { name: string } | null }) => {
        picked.push(u.voice?.name ?? '');
      },
      addEventListener: vi.fn(),
    });
    createAppVoice().speak('Three beacons left.', { locale: 'en', mood: 'briefing' });
    expect(picked[0]).toBe('Microsoft Guy Online (Natural)');
  });
});
