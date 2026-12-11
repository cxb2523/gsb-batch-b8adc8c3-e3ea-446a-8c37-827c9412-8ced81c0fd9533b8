import { afterEach, describe, expect, it } from 'vitest';

import { a11y, defaultA11y, motionScale, resetA11y, setA11y } from './a11y';

afterEach(() => {
  resetA11y();
});

describe('a11y settings', () => {
  it('defaults off and toggles high contrast + reduce motion', () => {
    expect(a11y).toEqual(defaultA11y);
    expect(motionScale()).toBe(1);
    setA11y({ highContrast: true, reduceMotion: true });
    expect(a11y.highContrast).toBe(true);
    expect(a11y.reduceMotion).toBe(true);
    expect(motionScale()).toBe(0);
  });

  it('patches one flag without clearing the other', () => {
    setA11y({ highContrast: true, reduceMotion: true });
    setA11y({ reduceMotion: false });
    expect(a11y.highContrast).toBe(true);
    expect(a11y.reduceMotion).toBe(false);
    expect(motionScale()).toBe(1);
  });
});
