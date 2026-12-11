import { useEffect, useMemo, useRef, useSyncExternalStore } from 'react';
import { inputEngine, CODE_TO_INDEX, KEY_COUNT } from '../lib/input';

const RELEASED_SNAPSHOT = '0,0,0,0,0,0,0,0,0';

/**
 * Subscribe to the unified engine's per-key pressed state.
 *
 * Returns a 9-element boolean array that changes reference only when the
 * engine emits a press/release transition, so rapid input never causes extra
 * renders. The engine itself stores no React state, which keeps the hot
 * keyboard/touch path allocation-free apart from one snapshot per change.
 */
export function useInputState(): boolean[] {
  const serialized = useSyncExternalStore(
    inputEngine.subscribe.bind(inputEngine),
    inputEngine.getSerializedState.bind(inputEngine),
    () => RELEASED_SNAPSHOT,
  );

  return useMemo(
    () => serialized.split(',').map((bit) => bit === '1'),
    [serialized],
  );
}

/**
 * Wires physical keyboard events to the unified input engine for the lifetime
 * of the component that mounts it. Keydown auto-repeat is swallowed inside the
 * engine. A window `blur` releases every keyboard-held key so alt-tabbing
 * mid-hold can never leave a key stuck down.
 */
export function useKeyboardInput(active: boolean) {
  // Keep the latest `active` flag in a ref so the listeners are bound once.
  const activeRef = useRef(active);
  activeRef.current = active;

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      const index = CODE_TO_INDEX[event.code];
      if (index === undefined || !activeRef.current) return;
      event.preventDefault();
      inputEngine.pressKeyboard(index);
    };

    const handleKeyUp = (event: KeyboardEvent) => {
      const index = CODE_TO_INDEX[event.code];
      if (index === undefined || !activeRef.current) return;
      event.preventDefault();
      inputEngine.releaseKeyboard(index);
    };

    const releaseAllKeyboard = () => {
      // The browser stops delivering keyup once the window loses focus, so
      // release every keyboard source defensively. Touch sources are owned by
      // TouchOverlay and handled there.
      if (!activeRef.current) return;
      for (let index = 0; index < KEY_COUNT; index++) {
        inputEngine.releaseKeyboard(index);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);
    window.addEventListener('blur', releaseAllKeyboard);

    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
      window.removeEventListener('blur', releaseAllKeyboard);
      releaseAllKeyboard();
    };
  }, []);
}
