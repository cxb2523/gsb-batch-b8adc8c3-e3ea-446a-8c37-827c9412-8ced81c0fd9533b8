import { type AppDispatch, type RootState } from './../state/store';
import { useDispatch, useStore } from 'react-redux';
import { changeTurn } from '../state/slices/playersSlice';
import { useCallback } from 'react';
import { saveState } from '../game/storage/saveState';
import { isMoveQueueBusy } from '../game/movement/moveQueue';
import { getNextPlayer } from '../game/players/logic';

export const useChangeTurn = () => {
  const store = useStore<RootState>();
  const dispatch = useDispatch<AppDispatch>();

  return useCallback(() => {
    const state = store.getState();
    if (state.players.isGameEnded || state.players.players.length === 0) return;
    const { playerSequence, playerFinishOrder, currentPlayerColour } = state.players;
    dispatch(changeTurn(getNextPlayer(playerSequence, playerFinishOrder, currentPlayerColour)!));
    // Skip the transitional save while a movement is still animating; the next
    // save will persist the settled state.
    if (!isMoveQueueBusy()) saveState(store.getState());
  }, [dispatch, store]);
};
