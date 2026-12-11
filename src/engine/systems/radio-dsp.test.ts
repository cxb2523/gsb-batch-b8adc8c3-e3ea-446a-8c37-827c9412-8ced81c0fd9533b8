import { describe, expect, it } from 'vitest';
import { buildSignalCadence, normalizeRadioMode, prosodyForMood } from './radio-dsp';

describe('radio-dsp helpers', () => {
  it('normalizes persisted radio mode values including legacy booleans', () => {
    expect(normalizeRadioMode('signal')).toBe('signal');
    expect(normalizeRadioMode('voice')).toBe('voice');
    expect(normalizeRadioMode('off')).toBe('off');
    expect(normalizeRadioMode(false)).toBe('off');
    expect(normalizeRadioMode(true)).toBe('signal');
    expect(normalizeRadioMode(undefined)).toBe('signal');
  });

  it('calibrates mood prosody without crushing neural voice pitch', () => {
    const neuralBrief = prosodyForMood('briefing', true);
    const neuralUrgent = prosodyForMood('urgent', true);
    const neuralFatal = prosodyForMood('fatal', true);
    expect(neuralBrief.pitch).toBeGreaterThanOrEqual(0.92);
    expect(neuralUrgent.rate).toBeGreaterThan(neuralBrief.rate);
    expect(neuralFatal.rate).toBeLessThan(neuralBrief.rate);
    expect(neuralFatal.pitch).toBeLessThan(neuralUrgent.pitch);
  });

  it('builds bounded, clause-paced encrypted signal cadences across Latin and CJK copy', () => {
    const en = buildSignalCadence(
      "It's seen you. Spotters up top, lurchers on the ground.",
      'urgent',
    );
    const zh = buildSignalCadence(
      '最后一段。码头上还有三座信标在召集机器。关掉它们，然后上接应艇。',
      'briefing',
    );
    expect(en.pulses.length).toBeGreaterThanOrEqual(4);
    expect(zh.pulses.length).toBeGreaterThanOrEqual(4);
    expect(en.totalSec).toBeLessThanOrEqual(2.0);
    expect(zh.totalSec).toBeLessThanOrEqual(2.7);
    for (let i = 1; i < en.pulses.length; i += 1) {
      expect(en.pulses[i]!.offsetSec).toBeGreaterThan(en.pulses[i - 1]!.offsetSec);
    }
    expect(buildSignalCadence('   ').pulses).toHaveLength(0);
  });
});
