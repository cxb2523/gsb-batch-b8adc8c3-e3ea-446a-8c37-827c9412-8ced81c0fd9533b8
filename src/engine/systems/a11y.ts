/**
 * Small accessibility toggles: high-contrast HUD + reduce motion.
 * Persisted with settings; applied as documentElement classes + feel hooks.
 */

export type A11ySettings = {
  highContrast: boolean;
  reduceMotion: boolean;
};

export const defaultA11y: A11ySettings = {
  highContrast: false,
  reduceMotion: false,
};

const STORAGE_KEY = 'cordon.a11y.v1';

export let a11y: A11ySettings = { ...defaultA11y };

type Listener = (next: A11ySettings) => void;
const listeners = new Set<Listener>();
const notify = (): void => {
  for (const fn of listeners) {
    fn(a11y);
  }
};

export const applyA11yDom = (settings: A11ySettings = a11y): void => {
  if (typeof document === 'undefined') {
    return;
  }
  const root = document.documentElement;
  root.classList.toggle('a11y-contrast', settings.highContrast);
  root.classList.toggle('a11y-reduce-motion', settings.reduceMotion);
};

export const setA11y = (patch: Partial<A11ySettings>): A11ySettings => {
  a11y = { ...a11y, ...patch };
  applyA11yDom(a11y);
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(a11y));
  } catch {
    /* ignore */
  }
  notify();
  return a11y;
};

export const loadA11y = (): A11ySettings => {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<A11ySettings>;
      if (parsed && typeof parsed === 'object') {
        a11y = {
          highContrast: Boolean(parsed.highContrast),
          reduceMotion: Boolean(parsed.reduceMotion),
        };
      }
    }
  } catch {
    a11y = { ...defaultA11y };
  }
  applyA11yDom(a11y);
  return a11y;
};

export const resetA11y = (): A11ySettings => setA11y({ ...defaultA11y });

/** Scale factor for camera shake / motion blur when reduce-motion is on. */
export const motionScale = (): number => (a11y.reduceMotion ? 0 : 1);
