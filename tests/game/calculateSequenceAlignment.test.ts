import { describe, expect, it } from 'vitest';
import { calculateSequence } from '../../src/game/movement/calculateSequence';
import { getTokenAlignmentData } from '../../src/game/tokens/alignmentData';
import { tokenPaths } from '../../src/game/tokens/paths';
import { getToken } from '../../src/state/slices/playersSlice';
import { playerSequences } from '../../src/game/players/constants';
import type { RootState } from '../../src/state/store';
import type { TToken } from '../../src/types';
import { DUMMY_PLAYERS } from '../fixtures/players.dummy';
import { DUMMY_STATE } from '../fixtures/state.dummy';

function placeOnPath(token: TToken, pathIndex: number): void {
  token.coordinates = tokenPaths[token.colour][pathIndex];
  token.isLocked = false;
}

function buildState(): RootState {
  const state = structuredClone(DUMMY_STATE);
  state.players.players = structuredClone(DUMMY_PLAYERS);
  state.players.playerSequence = playerSequences.four;
  return state;
}

describe('calculateSequence keeps the simulated board layout consistent', () => {
  it('ends with the mover alone on the destination tile at full size when a lone enemy is captured away', () => {
    const state = buildState();
    const mover = getToken(state.players, 'blue', 0);
    placeOnPath(mover, 2);
    const enemy = getToken(state.players, 'red', 0);
    placeOnPath(enemy, 45);

    const { nextState } = calculateSequence(state, mover, 4);

    // Enemy left the tile -> mover is alone there and must be full size.
    expect(getToken(nextState.players, 'blue', 0).tokenAlignmentData).toEqual(
      getTokenAlignmentData(1)[0]
    );
    // Captured token got the base layout for a single occupant of its slot.
    expect(getToken(nextState.players, 'red', 0).tokenAlignmentData).toEqual(
      getTokenAlignmentData(1)[0]
    );
  });

  it('keeps a two-token stack correct when one is captured from a three-way pile', () => {
    const state = buildState();
    const mover = getToken(state.players, 'blue', 0);
    placeOnPath(mover, 2);
    // Two enemies stacked on the destination.
    const redA = getToken(state.players, 'red', 0);
    const redB = getToken(state.players, 'red', 1);
    placeOnPath(redA, 45);
    placeOnPath(redB, 45);

    const { nextState } = calculateSequence(state, mover, 4);

    // Both enemies returned to base; the mover sits alone on the tile.
    expect(getToken(nextState.players, 'blue', 0).tokenAlignmentData).toEqual(
      getTokenAlignmentData(1)[0]
    );
  });

  it('assigns a two-token layout when joining a teammate on the destination', () => {
    const state = buildState();
    const mover = getToken(state.players, 'blue', 0);
    placeOnPath(mover, 2);
    const teammate = getToken(state.players, 'blue', 1);
    placeOnPath(teammate, 6);

    const { nextState } = calculateSequence(state, mover, 4);

    const two = getTokenAlignmentData(2);
    expect(getToken(nextState.players, 'blue', 0).tokenAlignmentData).toEqual(two[0]);
    expect(getToken(nextState.players, 'blue', 1).tokenAlignmentData).toEqual(two[1]);
  });

  it('restores full size on the tile a moving token vacates', () => {
    const state = buildState();
    // Two blue tokens stacked on the start, the mover leaves.
    const mover = getToken(state.players, 'blue', 0);
    const stayer = getToken(state.players, 'blue', 1);
    placeOnPath(mover, 0);
    placeOnPath(stayer, 0);
    mover.tokenAlignmentData = getTokenAlignmentData(2)[0];
    stayer.tokenAlignmentData = getTokenAlignmentData(2)[1];

    const { nextState } = calculateSequence(state, mover, 4);

    expect(getToken(nextState.players, 'blue', 1).tokenAlignmentData).toEqual(
      getTokenAlignmentData(1)[0]
    );
  });
});
