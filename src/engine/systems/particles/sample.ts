/**
 * Shared sampling for particles, debris, and impacts: intervals, cone directions.
 */
type Vec = { x: number; y: number; z: number };

export const TAU = 2 * Math.PI;

/** Uniform sample in [a, b]. */
export const between = (rand: () => number, a: number, b: number) => a + (b - a) * rand();

/** Log-uniform in [a, b] (biased toward the low end; a and b must be > 0). */
export const logBetween = (rand: () => number, a: number, b: number) => a * (b / a) ** rand();

/**
 * Uniform direction in a cone around axis (unit vector) with half-angle half (rad); writes into out and returns it.
 */
export const coneDir = <T extends Vec>(axis: Vec, half: number, rand: () => number, out: T): T => {
  const cosT = 1 - rand() * (1 - Math.cos(half)),
    sinT = Math.sqrt(1 - cosT * cosT),
    phi = rand() * TAU,
    // Perpendicular basis u, w to axis: cross with a vector not parallel to axis
    [ax, ay, az] = Math.abs(axis.y) < 0.9 ? [0, 1, 0] : [1, 0, 0],
    ux0 = ay * axis.z - az * axis.y,
    uy0 = az * axis.x - ax * axis.z,
    uz0 = ax * axis.y - ay * axis.x,
    ul = Math.hypot(ux0, uy0, uz0),
    ux = ux0 / ul,
    uy = uy0 / ul,
    uz = uz0 / ul,
    wx = axis.y * uz - axis.z * uy,
    wy = axis.z * ux - axis.x * uz,
    wz = axis.x * uy - axis.y * ux,
    a = sinT * Math.cos(phi),
    b = sinT * Math.sin(phi);
  out.x = axis.x * cosT + ux * a + wx * b;
  out.y = axis.y * cosT + uy * a + wy * b;
  out.z = axis.z * cosT + uz * a + wz * b;
  return out;
};
