// Where the gems are on a scrolling board of lanes: which lane each is in and how far up
// the board. The board is ruled into rows a beat apart; a gem sits in the middle of a row,
// half way between two beat bars, and rides the board as it scrolls towards the strike
// line at z 0, where it goes. Rows are given their gems once, as they come onto the far
// end, so nothing already on the board ever moves but with the board. Plain arithmetic.

// How long a lane's flash lasts after a gem reaches the strike line in it, in seconds.
export const FLASH_SEC = 0.18;
// The most gems one row is given.
export const ROW_MOST = 2;
// A row is given gems a little more often than the count asks, since a board that is full
// turns some away.
const KEEN = 1.2;

// `random` gives numbers from 0 to 1; `lanes` is how many lanes there are and `bar` how
// far apart the rows are, in world units.
export function createGems({ random = Math.random, lanes = 5, bar = 5 } = {}) {
  // The gems on the board, oldest first: each `{ id, lane, row, z }`, `row` the number of
  // its row on the board, which it keeps, and `z` where that is in the world now.
  const list = [];
  // How strongly each lane's target is flashing, 1 falling to 0.
  const flashes = new Float32Array(lanes);
  let nextId = 1;
  // How far the board had scrolled at the last step (null before the first), and the
  // furthest row that has been given its gems.
  let last = null;
  let filledTo = 0;

  // Where the middle of row `row` is in the world once the board has scrolled `total`.
  const zOf = (row, total) => row * bar + bar / 2 + total;
  // The furthest row that is on a board `long` long.
  const farRow = (total, long) => Math.ceil((-long - total - bar / 2) / bar);

  function reset() {
    list.length = 0;
    flashes.fill(0);
    last = null;
  }

  // Gives row `row` its gems: each of its chances comes up as often as keeps the board at
  // about `count`, and never takes it past that.
  function fill(row, total, long, count) {
    const rows = Math.max(long / bar, 1);
    const chance = Math.min((count / rows / ROW_MOST) * KEEN, 1);
    const taken = [];
    for (let i = 0; i < ROW_MOST; i++) {
      if (list.length >= count) return;
      if (random() >= chance) continue;
      let lane = Math.min(Math.floor(random() * lanes), lanes - 1);
      while (taken.includes(lane)) lane = (lane + 1) % lanes;
      taken.push(lane);
      list.push({ id: nextId++, lane, row, z: zOf(row, total) });
    }
  }

  // Moves on by `dt` seconds. `total` is how far the board has scrolled in all, in world
  // units, `long` how far the board runs back from the strike line, and `count` the most
  // gems wanted on it.
  function step({ total, long, count, dt }) {
    for (let i = 0; i < lanes; i++) flashes[i] = Math.max(flashes[i] - dt / FLASH_SEC, 0);
    // A board that has gone backwards, or on by more than its own length, is a new board.
    if (last !== null && (total < last || total - last > long)) reset();
    const opening = last === null;
    // An opening board has every row filled, from the strike line back.
    if (opening) filledTo = Math.ceil((-total - bar / 2) / bar);
    last = total;

    let kept = 0;
    for (const gem of list) {
      gem.z = zOf(gem.row, total);
      if (gem.z >= 0) flashes[gem.lane] = 1;
      else list[kept++] = gem;
    }
    list.length = kept;

    const far = farRow(total, long);
    while (filledTo > far) {
      filledTo -= 1;
      fill(filledTo, total, long, count);
    }
    // A longer board has no rows to give back; a shorter one keeps what is on it.
    if (filledTo < far && opening) filledTo = far;
  }

  // Whether there is anything left to move on: a gem on the board, or a target still lit.
  const busy = () => list.length > 0 || flashes.some((flash) => flash > 0);

  return { step, reset, busy, list, flashes };
}
