import { describe, expect, it } from 'vitest';
import {
  BREAK,
  hurtDecay,
  scoreFireSpot,
  scoreHideSpot,
  shouldBreakOff,
  type SpotView,
} from './lurcher-tactics';

const at = (x: number, z: number) => ({ x, y: 0, z });
const sees = (standing: boolean, low: boolean) => (): SpotView => ({ standing, low });
const base = {
  self: at(0, -10),
  player: at(0, 0),
  // yaw = π: player faces +z
  playerYaw: Math.PI,
  allies: [],
  bias: 0,
  noise: 0,
};

describe('scoreFireSpot', () => {
  it('half cover beats open ground; open beats no line to player', () => {
    const spot = at(10, 0),
      peek = scoreFireSpot({ ...base, spot, view: sees(true, false) }, Infinity),
      open = scoreFireSpot({ ...base, spot, view: sees(true, true) }, Infinity),
      blind = scoreFireSpot({ ...base, spot, view: sees(false, false) }, Infinity);
    expect(peek).toBeLessThan(open);
    expect(open).toBeLessThan(blind);
  });

  it('avoids player forward: at equal distance prefer flank spot', () => {
    const view = sees(true, true),
      self = at(0, 0.001),
      front = scoreFireSpot({ ...base, self, spot: at(0, 12), view }, Infinity),
      side = scoreFireSpot({ ...base, self, spot: at(12, 0), view }, Infinity);
    expect(side).toBeLessThan(front);
  });

  it('spreads from ally angle: ally east favors west spot', () => {
    const view = sees(true, true),
      self = at(0, -12),
      allies = [at(12, 0)],
      east = scoreFireSpot({ ...base, self, allies, spot: at(12, 1), view }, Infinity),
      west = scoreFireSpot({ ...base, self, allies, spot: at(-12, 1), view }, Infinity);
    expect(west).toBeLessThan(east);
  });

  it('skips sight scoring when prior terms already worse than best', () => {
    let looked = 0;
    const view = () => {
      looked += 1;
      return { standing: true, low: false };
    };
    expect(scoreFireSpot({ ...base, spot: at(10, 0), view }, 1)).toBe(Infinity);
    expect(looked).toBe(0);
  });
});

describe('break off', () => {
  it('breaks off only after enough damage; one shot no, two yes', () => {
    expect(shouldBreakOff(26, 140, 'aim', 0)).toBe(false);
    expect(shouldBreakOff(52, 140, 'aim', 0)).toBe(true);
  });

  it('no break during telegraph, burst, lunge, or hide; not during move cooldown', () => {
    for (const phase of ['tele', 'burst', 'wind', 'lunge', 'recover', 'hide']) {
      expect(shouldBreakOff(100, 140, phase, 0)).toBe(false);
    }
    expect(shouldBreakOff(100, 140, 'move', 0.5)).toBe(false);
  });

  it('hurt accumulator decays over time', () => {
    expect(hurtDecay(52, BREAK.window * 2)).toBeLessThan(52 * 0.2);
  });

  it('hide spot must block LOS; not too far or too close to player', () => {
    const input = { self: at(0, -10), player: at(0, 0), noise: 0 };
    expect(scoreHideSpot({ ...input, spot: at(3, -12), view: sees(true, true) }, Infinity)).toBe(
      Infinity,
    );
    expect(
      scoreHideSpot({ ...input, spot: at(3, -12), view: sees(false, false) }, Infinity),
    ).toBeLessThan(Infinity);
    expect(scoreHideSpot({ ...input, spot: at(0, 10), view: sees(false, false) }, Infinity)).toBe(
      Infinity,
    );
    expect(scoreHideSpot({ ...input, spot: at(0, -2), view: sees(false, false) }, Infinity)).toBe(
      Infinity,
    );
  });
});
