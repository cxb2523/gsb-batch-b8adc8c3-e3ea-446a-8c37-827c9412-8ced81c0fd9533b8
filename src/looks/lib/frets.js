// The colours and measurements of the note highway (see scene/highway.js), shared by the
// scene, its gems and the tint that colours a row in the same five bands. Plain numbers.

// The five lanes' colours, left to right.
export const FRETS = ['#1fc640', '#e8262b', '#f5d90a', '#2a7df0', '#f28a1c'];

// How many lanes there are, half the board's width across them (the ridge's rows are 16
// wide), one lane's width, and the width of the rail down each side, in world units.
export const LANES = 5;
export const HALF = 8;
export const LANE = (HALF * 2) / LANES;
export const RAIL = 1.3;
// A beat bar every this many world units along the board.
export const BAR = 5;
// How far the board runs in front of the strike line, and how far it lies under the feet
// of the ridge's rows: more than a gem's height, so gems pass under rows lying flat.
export const FRONT = 60;
export const UNDER = 0.5;
// How fast the board scrolls, against how fast the ridge's rows travel back.
export const SCROLL = 0.55;
// The board runs this far past the last of the rows before it fades out, and is never
// shorter than `LEAST`, so that gems come from further off than the rows reach.
export const LEAD_IN = 30;
export const LEAST = 75;
// A scroll handed to a shader starts again after this far: a whole number of everything
// on the board that repeats, and small enough to stay exact in a float.
export const WRAP = BAR * 4096;
