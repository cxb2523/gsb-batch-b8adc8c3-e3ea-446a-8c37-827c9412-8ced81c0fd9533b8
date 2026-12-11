import { useDispatch, useStore } from 'react-redux';
import {
  deactivateAllTokens,
  getToken,
  markTokenAsReachedHome,
} from '../state/slices/playersSlice';
import { type TToken } from '../types';
import { useCaptureTokenInSameCoord } from './useCaptureTokenInSameCoord';
import { useMoveTokenForward } from './useMoveTokenForward';
import type { TMoveData } from '../types/tokens';
import { getAvailableSteps } from '../game/tokens/logic';
import { useCallback } from 'react';
import { calculateSequence } from '../game/movement/calculateSequence';
import { enqueueTokenMovement } from '../game/movement/moveQueue';
import { type AppDispatch, type RootState } from '../state/store';
import { ERRORS } from '../utils/errors';
import { saveState } from '../game/storage/saveState';
import { deleteSaveFromStorage } from '../game/storage/storage';

export function useMoveAndCaptureToken() {
  const moveToken = useMoveTokenForward();
  const captureToken = useCaptureTokenInSameCoord();
  const dispatch = useDispatch<AppDispatch>();
  const store = useStore<RootState>();
  return useCallback(
    async (token: TToken, diceNumber: number): Promise<TMoveData | null> => {
      if (diceNumber < 0) throw new Error(ERRORS.numberOfStepsNegative());

      // Queue the whole move+capture as one atomic unit. State is read only when
      // the task actually starts, so a second action triggered mid-animation
      // computes from the up-to-date board rather than a stale snapshot.
      return enqueueTokenMovement(dispatch, async (): Promise<TMoveData | null> => {
        const current = getToken(store.getState().players, token.colour, token.id);
        // Guard against moves computed from a stale token snapshot: the token may
        // have been captured/locked or already finished while this waited in the
        // queue. Re-check against the live board instead of trusting the caller.
        if (current.isLocked || current.hasTokenReachedHome) {
          dispatch(deactivateAllTokens(current.colour));
          return null;
        }
        if (getAvailableSteps(current) < diceNumber) {
          dispatch(deactivateAllTokens(current.colour));
          return null;
        }

        const { nextState, moveSequence, captureData } = calculateSequence(
          store.getState(),
          current,
          diceNumber
        );

        // The computed snapshot is internally consistent, so the in-flight guard
        // (raised by the queue) must not block persisting it.
        const snapshot = structuredClone(nextState);
        snapshot.players.isAnyTokenMoving = false;
        if (snapshot.players.isGameEnded) {
          deleteSaveFromStorage();
        } else {
          saveState(snapshot);
        }

        await moveToken(moveSequence, current);
        if (moveSequence.length === 0) return null;
        if (captureData.length !== 0) await captureToken(captureData, current);

        const { hasTokenReachedHome } = getToken(nextState.players, current.colour, current.id);
        const hasPlayerWon = nextState.players.players
          .find((p) => p.colour === current.colour)!
          .tokens.every((t) => t.hasTokenReachedHome);
        if (hasTokenReachedHome)
          dispatch(markTokenAsReachedHome({ colour: current.colour, id: current.id }));
        return {
          isCaptured: captureData.length !== 0,
          hasTokenReachedHome,
          hasPlayerWon,
        };
      });
    },
    [captureToken, dispatch, moveToken, store]
  );
}
