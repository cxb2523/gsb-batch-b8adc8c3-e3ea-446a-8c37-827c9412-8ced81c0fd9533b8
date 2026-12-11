import type { TPlayerColour, TCoordinate, TTokenAlignmentData } from '../../types';
import { defaultTokenAlignmentData, getTokenAlignmentData } from './alignmentData';

export type TAlignableToken = {
  colour: TPlayerColour;
  id: number;
  coordinates: TCoordinate;
};

export function getAlignmentKey(colour: TPlayerColour, id: number): string {
  return `${colour}_${id}`;
}

function getCoordKey({ x, y }: TCoordinate): string {
  return `${x},${y}`;
}

// The board never legitimately holds more than 16 tokens on one tile (4 players
// x 4 tokens). Guard against a larger group so a corrupted/edge state degrades
// gracefully instead of throwing inside a reducer and failing the whole move.
const MAX_TOKENS_PER_TILE = 16;

function getAlignmentForCount(count: number): TTokenAlignmentData[] {
  return getTokenAlignmentData(Math.min(count, MAX_TOKENS_PER_TILE));
}

/**
 * Computes the alignment data for every token based on how many tokens *actually*
 * occupy each tile right now.
 *
 * Tokens that share a coordinate are grouped together and laid out using the
 * alignment preset for that group's size, in the order the tokens appear in the
 * input array (player order, then token id). Tokens alone on a tile fall back to
 * the default alignment, so they always grow back to full size once the tile
 * empties out.
 */
export function computeTokenAlignment(
  tokens: TAlignableToken[]
): Map<string, TTokenAlignmentData> {
  const groups = new Map<string, TAlignableToken[]>();
  for (const token of tokens) {
    const key = getCoordKey(token.coordinates);
    const group = groups.get(key);
    if (group) group.push(token);
    else groups.set(key, [token]);
  }

  const alignmentByToken = new Map<string, TTokenAlignmentData>();
  for (const group of groups.values()) {
    const alignmentData = getAlignmentForCount(group.length);
    group.forEach((token, index) => {
      alignmentByToken.set(
        getAlignmentKey(token.colour, token.id),
        alignmentData[index] ?? defaultTokenAlignmentData
      );
    });
  }
  return alignmentByToken;
}
