import { useCallback } from 'react';
import { unlockToken } from '../state/slices/playersSlice';
import type { TTokenColourAndId } from '../types';
import { useDispatch } from 'react-redux';
import type { AppDispatch } from '../state/store';

/**
 * Unlocks a token onto its start tile. The start tile's stacking layout (and
 * the tile the token left) is recomputed inside the reducer from the real token
 * count, so no manual alignment pass is needed here.
 */
export const useUnlockAndAlignTokens = () => {
  const dispatch = useDispatch<AppDispatch>();
  return useCallback(
    ({ colour, id }: TTokenColourAndId) => {
      dispatch(unlockToken({ colour, id }));
    },
    [dispatch]
  );
};
