import { useCallback } from 'react';
import { useDispatch } from 'react-redux';
import { updateTokenCoordinatesAndDirection } from '../state/slices/playersSlice';
import type { AppDispatch } from '../state/store';
import type { TPlayerColour, TCoordinate, TTokenDirection } from '../types';

type TUpdateTokenPositionAndAlignmentParams = {
  colour: TPlayerColour;
  id: number;
  newCoords: TCoordinate;
  direction: TTokenDirection;
};

/**
 * Moves a token to a new coordinate. Alignment of every affected tile is
 * re-derived inside the reducer from the real token count, so the caller does
 * not need to (and must not) apply per-tile alignment manually.
 */
export const useUpdateTokenPositionAndAlignment = () => {
  const dispatch = useDispatch<AppDispatch>();
  return useCallback(
    ({ colour, id, newCoords, direction }: TUpdateTokenPositionAndAlignmentParams) => {
      dispatch(updateTokenCoordinatesAndDirection({ colour, id, newCoords, direction }));
    },
    [dispatch]
  );
};
