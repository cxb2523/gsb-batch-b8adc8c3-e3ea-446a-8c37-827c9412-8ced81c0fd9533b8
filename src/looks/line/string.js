// Strings over a board: the live row is one thick wound string of bright steel, and the
// rows behind it are thinner strings ringing out as they travel back. There is no curtain,
// so whatever lies under the strings shows between them.
import { clamp, exp, float, max, mix, select, sin, varying, vec3 } from 'three/tsl';
import { baseHalf, coreAt, halo, haloAt, keepBrightest, px, signal } from '../lib/line-kit.js';

// The live string's core against the line width setting, and an old string's at the near
// and far ends of the ridge.
const NEAR_WIDE = 0.85;
const FAR_WIDE = 0.35;
// How far a string's glow reaches, in CSS pixels.
const GLOW = 4;
// The live string is a round wire of nickel.
const NICKEL = [0.6, 0.62, 0.66];

// How thick it is, against the line width setting, and how much further its glow reaches
// than an old string's; how bright that glow is, and how far it is lifted from the lane's
// colour towards white.
const LIVE_WIDE = 12.6;
const LIVE_GLOW = 1.3;
const LIVE_LIT = 0.75;
const LIVE_WHITE = 0.5;
// How far the metal takes the colour of the lane it crosses, and how dark it is at its rim
// against its middle.
const DYED = 0.8;
const RIM = 0.2;
// The highlight along it: where across the wire it lies (-1 to 1), how wide it is and how
// bright.
const SHINE_AT = 0.1;
const SHINE_WIDE = 0.28;
const SHINE = 1.5;
// Its windings: how many turns across the whole row, how far each leans across the wire
// (radians of the turn), and how deep their shading is.
const WINDINGS = 300;
const LEAN = 0.5;
const WOUND = 0.9;
// How far a string's colour is deepened towards black where it is drawn as ink.
const INK = 0.55;

export default {
  name: 'string',
  build: (c) => {
    const live = c.row.live;
    const core = baseHalf(c).mul(select(live, float(LIVE_WIDE), mix(float(FAR_WIDE), float(NEAR_WIDE), c.row.near)));
    // The live string's glow swells with each beat, as a string just plucked.
    const pluck = signal(c, 'beat').mul(0.6).add(1);
    const reach = px(c, GLOW).mul(select(live, pluck.mul(LIVE_GLOW), c.row.near.mul(0.6).add(0.4)));
    const tube = halo(c, { core, reach });
    const isLive = varying(select(live, float(1), float(0)));

    const body = coreAt(tube.d, tube.core);
    const glow = haloAt(tube.d, tube.reach).mul(tube.strength).mul(0.7);
    const strength = max(body, glow).mul(c.fade);
    const own = c.tint;
    // An old string is light: its colour, hot in its core.
    const ringing = mix(own, mix(own, vec3(1), 0.5).mul(1.6), body).mul(strength);
    // The live one is a wire in its own glow: round, so dark towards its rim, with a
    // highlight along it and fine windings leaning across it.
    const over = clamp(c.across.mul(tube.half).div(tube.core), -1, 1);
    const round = over.mul(over).oneMinus().max(0).sqrt();
    const turns = sin(c.along.mul(WINDINGS * 2 * Math.PI).add(over.mul(LEAN))).mul(0.5).add(0.5);
    const off = over.sub(SHINE_AT).div(SHINE_WIDE);
    const shine = exp(off.mul(off).negate());
    const nickel = mix(vec3(...NICKEL), own, DYED);
    const wire = nickel.mul(round.mul(1 - RIM).add(RIM)).mul(turns.mul(WOUND).oneMinus()).add(vec3(SHINE).mul(shine).mul(round));
    const aglow = mix(own, vec3(1), LIVE_WHITE).mul(glow).mul(LIVE_LIT);
    const strung = mix(aglow, wire, body);
    // On a dark background the strings are light that only brightens; on a light one, ink.
    const lit = mix(ringing, strung, isLive);
    const inked = mix(vec3(1), mix(own, vec3(0), INK), strength);
    return {
      width: tube.width,
      colour: mix(lit, inked, c.light),
      curtain: false,
      ...keepBrightest(c),
    };
  },
};
