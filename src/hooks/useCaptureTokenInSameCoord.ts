import { useDispatch, useStore } from 'react-redux';
import {
  deactivateAllTokens,
  lockToken,
  updateTokenCoordinatesAndDirection,
} from '../state/slices/playersSlice';
import { type TSequenceCalculationResult } from '../types';
import { type TToken } from '../types';
import { useCallback } from 'react';
import { transitionStates } from '../game/tokens/constants';
import { getGloballyUniqueTokenId } from '../game/tokens/logic';
import { useCoordsToPosition } from './useCoordsToPosition';
import { tokenMotionRegistry } from '../game/movement/tokenMotionRegistry';
import { sleep } from '../utils/sleep';
import type { RootState } from '../state/store';

const CAPTURE_STAGGER_MS = 250;

export function useCaptureTokenInSameCoord() {
  const dispatch = useDispatch();
  const store = useStore<RootState>();
  const getPosition = useCoordsToPosition();

  return useCallback(
    async (
      captureData: TSequenceCalculationResult['captureData'],
      capturingToken: TToken
    ): Promise<void> => {
      dispatch(deactivateAllTokens(capturingToken.colour));

      const { durationMs, timingFn } = transitionStates.backward;
      const entryPromises: Promise<void>[] = [];
      for (let i = 0; i < captureData.length; i++) {
        const { token, moveSequence } = captureData[i];
        const { colour, id } = token;
        const entry = tokenMotionRegistry.get(getGloballyUniqueTokenId(colour, id));
        if (!entry) {
          // No mounted token to animate (e.g. data-only context): still send
          // it home so state and view never disagree.
          dispatch(lockToken({ colour, id }));
          continue;
        }
        entry.setExternallyAnimating(true);
        const animateToken = async () => {
          try {
            for (const coord of moveSequence) {
              // Walk the token back one tile at a time. Each reducer call
              // re-derives the alignment of both the tile it left and the
              // tile it now occupies, so intermediate tiles refresh too.
              dispatch(
                updateTokenCoordinatesAndDirection({
                  colour,
                  id,
                  newCoords: coord,
                  direction: 'backward',
                })
              );
              const updatedToken = store
                .getState()
                .players.players.find((p) => p.colour === colour)!
                .tokens.find((t) => t.id === id)!;
              const { x, y } = getPosition(coord, updatedToken.tokenAlignmentData);
              await entry.animateTo(x, y, { duration: durationMs / 1000, ease: timingFn });
            }
            dispatch(lockToken({ colour, id }));
          } finally {
            entry.setExternallyAnimating(false);
          }
        };
        entryPromises.push(animateToken());
        // Stagger the start of co-located captures so they don't animate as one
        // indistinct blob, preserving the original tactile feel.
        if (i < captureData.length - 1) await sleep(CAPTURE_STAGGER_MS);
      }
      await Promise.all(entryPromises);
    },
    [dispatch, getPosition, store]
  );
}
