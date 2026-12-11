import { describe, expect, it } from 'vitest';
import playersReducer, {
  getPlayer,
  getToken,
  lockToken,
  markTokenAsReachedHome,
  initialState,
  unlockToken,
  updateTokenCoordinatesAndDirection,
  type TPlayerState,
} from '../../src/state/slices/playersSlice';
import {
  defaultTokenAlignmentData,
  getTokenAlignmentData,
} from '../../src/game/tokens/alignmentData';
import { TOKEN_LOCKED_COORDINATES, TOKEN_START_COORDINATES } from '../../src/game/tokens/constants';
import { tokenPaths } from '../../src/game/tokens/paths';
import { playerSequences } from '../../src/game/players/constants';
import { DUMMY_PLAYERS } from '../fixtures/players.dummy';

function buildState(): TPlayerState {
  return {
    ...structuredClone(initialState),
    players: structuredClone(DUMMY_PLAYERS),
    playerSequence: playerSequences.four,
  };
}

function placeOnPath(state: TPlayerState, colour: keyof typeof tokenPaths, id: number, index: number) {
  const token = getToken(state, colour, id);
  token.coordinates = tokenPaths[colour][index];
  token.isLocked = false;
  return token;
}

describe('Test tile alignment stays in sync with real token counts', () => {
  it('gives a lone token full size after it moves onto an empty tile', () => {
    const state = buildState();
    const mover = getToken(state, 'blue', 0);
    const destination = tokenPaths.blue[5];

    const next = playersReducer(
      state,
      updateTokenCoordinatesAndDirection({
        colour: 'blue',
        id: 0,
        newCoords: destination,
        direction: 'forward',
      })
    );

    expect(getToken(next, 'blue', 0).tokenAlignmentData).toEqual(defaultTokenAlignmentData);
    expect(mover.isLocked).toBe(true);
  });

  it('re-expands the remaining tokens when one of a three-stack moves away', () => {
    const state = buildState();
    const shared = tokenPaths.blue[5];
    [0, 1, 2].forEach((id) => (getToken(state, 'blue', id).coordinates = shared));

    const crowded = playersReducer(
      state,
      updateTokenCoordinatesAndDirection({
        colour: 'blue',
        id: 0,
        newCoords: tokenPaths.blue[6],
        direction: 'forward',
      })
    );

    const twoStack = getTokenAlignmentData(2);
    expect(getToken(crowded, 'blue', 1).tokenAlignmentData).toEqual(twoStack[0]);
    expect(getToken(crowded, 'blue', 2).tokenAlignmentData).toEqual(twoStack[1]);
    // The token that left is now alone -> full size, no stale shrink.
    expect(getToken(crowded, 'blue', 0).tokenAlignmentData).toEqual(defaultTokenAlignmentData);
  });

  it('re-expands a single remaining token to full size when the other leaves', () => {
    const state = buildState();
    const shared = tokenPaths.blue[5];
    [0, 1].forEach((id) => (getToken(state, 'blue', id).coordinates = shared));

    const next = playersReducer(
      state,
      updateTokenCoordinatesAndDirection({
        colour: 'blue',
        id: 0,
        newCoords: tokenPaths.blue[6],
        direction: 'forward',
      })
    );

    expect(getToken(next, 'blue', 1).tokenAlignmentData).toEqual(defaultTokenAlignmentData);
  });

  it('restores a captured token to full size and re-lays out the tile it flees', () => {
    const state = buildState();
    const shared = tokenPaths.red[20];
    const captured = placeOnPath(state, 'red', 0, 20);
    const bystander = placeOnPath(state, 'red', 1, 20);
    captured.tokenAlignmentData = getTokenAlignmentData(2)[0];
    bystander.tokenAlignmentData = getTokenAlignmentData(2)[1];

    const next = playersReducer(state, lockToken({ colour: 'red', id: 0 }));

    expect(getToken(next, 'red', 0).tokenAlignmentData).toEqual(defaultTokenAlignmentData);
    expect(getToken(next, 'red', 0).coordinates).toEqual(TOKEN_LOCKED_COORDINATES.red[0]);
    // The token left behind is alone now.
    expect(getToken(next, 'red', 1).tokenAlignmentData).toEqual(defaultTokenAlignmentData);
    expect(getToken(next, 'red', 1).coordinates).toEqual(shared);
  });

  it('re-lays out the destination tile when a token is locked back into a crowded base', () => {
    const state = buildState();
    const base = TOKEN_LOCKED_COORDINATES.blue[0];
    // Two tokens already sharing one locked base slot (e.g. after a capture).
    getToken(state, 'blue', 1).coordinates = base;
    getToken(state, 'blue', 0).coordinates = tokenPaths.blue[10];
    getToken(state, 'blue', 0).isLocked = false;

    const next = playersReducer(state, lockToken({ colour: 'blue', id: 0 }));

    const baseTokens = getPlayer(next, 'blue').tokens.filter(
      (t) => t.coordinates.x === base.x && t.coordinates.y === base.y
    );
    const expected = getTokenAlignmentData(baseTokens.length);
    baseTokens.forEach((t, i) => {
      expect(t.tokenAlignmentData).toEqual(expected[i]);
    });
  });

  it('unlocks onto the start tile and re-lays out the token it joins', () => {
    const state = buildState();
    const start = TOKEN_START_COORDINATES.blue;
    placeOnPath(state, 'blue', 0, 0);
    getToken(state, 'blue', 0).coordinates = start;
    getToken(state, 'blue', 1).isLocked = true;

    const next = playersReducer(state, unlockToken({ colour: 'blue', id: 1 }));

    const expected = getTokenAlignmentData(2);
    expect(getToken(next, 'blue', 0).tokenAlignmentData).toEqual(expected[0]);
    expect(getToken(next, 'blue', 1).tokenAlignmentData).toEqual(expected[1]);
  });

  it('re-lays out the tile a token leaves when it moves on and reaches home', () => {
    const state = buildState();
    const lastIndex = tokenPaths.blue.length - 1;
    const shared = tokenPaths.blue[lastIndex - 4];
    // Two tokens stacked on a middle tile, both showing the 2-token layout.
    placeOnPath(state, 'blue', 0, lastIndex - 4);
    placeOnPath(state, 'blue', 1, lastIndex - 4);
    getToken(state, 'blue', 0).tokenAlignmentData = getTokenAlignmentData(2)[0];
    getToken(state, 'blue', 1).tokenAlignmentData = getTokenAlignmentData(2)[1];

    // One of them walks the final four steps onto the home tile.
    let next = playersReducer(
      state,
      updateTokenCoordinatesAndDirection({
        colour: 'blue',
        id: 0,
        newCoords: tokenPaths.blue[lastIndex],
        direction: 'forward',
      })
    );
    next = playersReducer(next, markTokenAsReachedHome({ colour: 'blue', id: 0 }));

    expect(getToken(next, 'blue', 0).hasTokenReachedHome).toBe(true);
    expect(getToken(next, 'blue', 0).isActive).toBe(false);
    // Alone on the home tile -> full size.
    expect(getToken(next, 'blue', 0).tokenAlignmentData).toEqual(defaultTokenAlignmentData);
    // The token left behind on the middle tile is alone now -> full size again.
    expect(getToken(next, 'blue', 1).coordinates).toEqual(shared);
    expect(getToken(next, 'blue', 1).tokenAlignmentData).toEqual(defaultTokenAlignmentData);
  });

  it('keeps alignment stable across repeated enter/leave cycles', () => {
    let state = buildState();
    const shared = tokenPaths.blue[8];
    const other = tokenPaths.blue[9];

    for (let round = 0; round < 50; round++) {
      state = playersReducer(
        state,
        updateTokenCoordinatesAndDirection({
          colour: 'blue',
          id: 0,
          newCoords: shared,
          direction: 'forward',
        })
      );
      state = playersReducer(
        state,
        updateTokenCoordinatesAndDirection({
          colour: 'blue',
          id: 1,
          newCoords: shared,
          direction: 'forward',
        })
      );

      const expectedTwo = getTokenAlignmentData(2);
      expect(getToken(state, 'blue', 0).tokenAlignmentData).toEqual(expectedTwo[0]);
      expect(getToken(state, 'blue', 1).tokenAlignmentData).toEqual(expectedTwo[1]);

      state = playersReducer(
        state,
        updateTokenCoordinatesAndDirection({
          colour: 'blue',
          id: 0,
          newCoords: other,
          direction: 'forward',
        })
      );
      state = playersReducer(
        state,
        updateTokenCoordinatesAndDirection({
          colour: 'blue',
          id: 1,
          newCoords: other,
          direction: 'forward',
        })
      );

      state = playersReducer(
        state,
        updateTokenCoordinatesAndDirection({
          colour: 'blue',
          id: 0,
          newCoords: tokenPaths.blue[0],
          direction: 'forward',
        })
      );
      state = playersReducer(
        state,
        updateTokenCoordinatesAndDirection({
          colour: 'blue',
          id: 1,
          newCoords: tokenPaths.blue[0],
          direction: 'forward',
        })
      );
    }

    expect(getToken(state, 'blue', 0).tokenAlignmentData).toEqual(getTokenAlignmentData(2)[0]);
    expect(getToken(state, 'blue', 1).tokenAlignmentData).toEqual(getTokenAlignmentData(2)[1]);
  });
});
