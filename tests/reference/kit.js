// What the plain arithmetic of the lands' heights is made of (see land-heights.test.js).

// Eases from 0 at `from` to 1 at `to`.
export const ease = (from, to, x) => {
  const t = Math.min(Math.max((x - from) / (to - from), 0), 1);
  return t * t * (3 - 2 * t);
};

// How far the world x, z lies outside the level court `{ left, right, near, far }`, in
// world units: 0 on it.
export const beyond = (court, x, z) => Math.hypot(Math.max(court.left - x, 0, x - court.right), Math.max(court.far - z, 0, z - court.near));
