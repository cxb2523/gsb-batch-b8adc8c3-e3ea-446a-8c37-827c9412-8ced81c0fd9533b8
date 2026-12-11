import { describe, expect, it } from 'vitest';
import { CHATTER_GAP, createChatterGate } from './radio-gate';

describe('chatter gate', () => {
  it('keeps a gap between any two lines and a cooldown per line', () => {
    const gate = createChatterGate();
    expect(gate.canSay('hit', 0)).toBe(true);
    gate.mark('hit', 0);
    expect(gate.canSay('lurcher', CHATTER_GAP - 1)).toBe(false);
    expect(gate.canSay('lurcher', CHATTER_GAP)).toBe(true);
    expect(gate.canSay('hit', CHATTER_GAP)).toBe(false);
    expect(gate.canSay('hit', 30)).toBe(true);
  });

  it('says once-per-run lines once until reset', () => {
    const gate = createChatterGate();
    gate.mark('med', 0);
    expect(gate.canSay('med', 1000)).toBe(false);
    gate.reset();
    expect(gate.canSay('med', 0)).toBe(true);
  });

  it('lets the death line through the gap', () => {
    const gate = createChatterGate();
    gate.mark('hit', 0);
    expect(gate.canSay('dead', 1)).toBe(true);
  });
});
