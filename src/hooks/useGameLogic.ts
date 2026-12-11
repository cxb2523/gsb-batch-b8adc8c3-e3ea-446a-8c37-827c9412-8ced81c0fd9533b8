import { useEffect, useCallback, useRef } from 'react';
import { useAtom, useSetAtom, useAtomValue } from 'jotai';
import {
  screenAtom,
  currentLevelAtom,
  playerStateAtom,
  currentStepAtom,
  startTimeAtom,
  finalTimeAtom,
} from '../atoms/gameAtoms';
import { inputEngine } from '../lib/input';
import { useKeyboardInput } from './useInput';

const EMPTY_STATE = [0, 0, 0, 0, 0, 0, 0, 0, 0];

export function useGameLogic() {
  const setScreen = useSetAtom(screenAtom);
  const currentLevel = useAtomValue(currentLevelAtom);
  const setPlayerState = useSetAtom(playerStateAtom);
  const [currentStep, setCurrentStep] = useAtom(currentStepAtom);
  const [startTime, setStartTime] = useAtom(startTimeAtom);
  const setFinalTime = useSetAtom(finalTimeAtom);

  // Physical keyboard feeds the shared engine only while the game screen owns
  // input. Touch is wired separately by TouchOverlay.
  const gameActive = useAtomValue(screenAtom) === 'game';
  useKeyboardInput(gameActive);

  // Refs hold the latest values for the engine subscription callback while
  // keeping the subscription itself stable (bound once for the app's lifetime).
  const stateRef = useRef({ currentLevel, currentStep, startTime });
  stateRef.current = { currentLevel, currentStep, startTime };

  const resetGameState = useCallback(() => {
    // Single authoritative reset: engine releases every source (keyboard and
    // all touches) and stops every sounding note, then game state re-baselines.
    inputEngine.reset();
    setPlayerState([...EMPTY_STATE]);
    setCurrentStep(0);
    setStartTime(0);
  }, [setPlayerState, setCurrentStep, setStartTime]);

  const checkWinCondition = useCallback(
    (pressed: readonly boolean[]) => {
      const { currentLevel: level, currentStep: step, startTime: time } = stateRef.current;
      if (!level) return;

      const targetPattern = level.patterns[step];
      const match = pressed.every((isPressed, index) => (isPressed ? 1 : 0) === targetPattern[index]);
      if (!match) return;

      if (step < level.patterns.length - 1) {
        setCurrentStep(step + 1);
        return;
      }

      // Level complete: release all keys/notes and show the result screen.
      inputEngine.reset();
      setPlayerState([...EMPTY_STATE]);
      setFinalTime(Date.now() - time);
      setScreen('result');
    },
    [setCurrentStep, setFinalTime, setScreen, setPlayerState],
  );

  // Subscribe to the one shared key state. Every press/release — whether it
  // came from the keyboard or a touch — arrives here exactly once.
  useEffect(() => {
    const handleInputChange = (pressed: readonly boolean[]) => {
      const numericState = pressed.map((isPressed) => (isPressed ? 1 : 0));

      // Start the timer on the first press of a level.
      setStartTime((prevStartTime) => (prevStartTime === 0 ? Date.now() : prevStartTime));
      setPlayerState(numericState);
      checkWinCondition(pressed);
    };

    const unsubscribe = inputEngine.subscribe(handleInputChange);
    return unsubscribe;
  }, [checkWinCondition, setPlayerState, setStartTime]);

  // Re-baseline whenever a new level loads (covers next-level transitions too).
  useEffect(() => {
    resetGameState();
  }, [currentLevel, resetGameState]);

  return { resetGameState };
}
