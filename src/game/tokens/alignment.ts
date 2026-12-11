import type { Dispatch, UnknownAction } from '@reduxjs/toolkit';
import type { TToken } from '../../types';
import { setTokenAlignmentData } from '../../state/slices/playersSlice';
import { areCoordsEqual } from '../coords/logic';
import { getTokenAlignmentData } from './alignmentData';

export {
  defaultTokenAlignmentData,
  tokenAlignmentData,
  getTokenAlignmentData,
} from './alignmentData';

export function applyAlignmentData(tokens: TToken[], dispatch: Dispatch<UnknownAction>) {
  if (!tokens.every((t) => areCoordsEqual(t.coordinates, tokens[0].coordinates)))
    throw new Error('All tokens must have the same coordinate');

  const alignmentData = getTokenAlignmentData(tokens.length);

  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i];
    dispatch(
      setTokenAlignmentData({
        colour: token.colour,
        id: token.id,
        newAlignmentData: alignmentData[i],
      })
    );
  }
}
