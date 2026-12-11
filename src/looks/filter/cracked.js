// A cracked screen. Each hit in the music strikes the glass somewhere new: cracks run out
// from the point of impact, jagged and branching off at kinks, with rings of cracks round
// it; every shard shows the picture a little shifted and tilted, and the cracks catch a
// slowly wandering light, more brightly with the treble. A fresh crack heals over a few
// bars, drawing back into its point; one old crack stays for good.
import { HalfFloatType, Vector4 } from 'three/webgpu';
import { Fn, If, abs, atan, clamp, cos, dot, exp, float, floor, fract, ivec2, length, log, max, min, mix, mod, pow, rand, rtt, sin, smoothstep, uniform, uv as targetUV, vec2, vec3, vec4 } from 'three/tsl';
import { groundOf, handOn } from '../lib/filter-ground.js';
import { onsetOf, signal } from '../lib/filter-kit.js';

// Strikes on the glass at once, beside the old crack that stays.
const STRIKES = 3;
// The old crack: where it is (screen uv), how far it reaches (in screen heights), its spokes,
// its rings and its seed.
const OLD = { at: [0.84, 0.8], reach: 0.34, spokes: 9, rings: 4, seed: 37 };
// A strike's reach in screen heights, for the softest and the hardest hit; a drop in the
// music strikes this much harder.
const REACH = [0.2, 0.38];
const DROP_REACH = 1.45;
// Seconds between strikes at the least; a strike only lands once its slot has healed.
const GAP = 2;
// Seconds a fresh crack takes to run out to its full length, how long it holds, and how
// long it takes to heal after that. With less motion asked for it fades in over CALM_IN.
const GROW = 0.15;
const HOLD = 1.5;
const HEAL = 5;
const CALM_IN = 0.8;
// The spider web: a crack's rings sit at RING0 screen heights from the point and each
// RING_STEP times further out than the last, each ring segment moved in or out by up to
// RING_JITTER of its radius. Inside the first ring the glass is crushed into grains of
// CRUSH CSS pixels.
const RING0 = 0.02;
const RING_STEP = 1.62;
const RING_JITTER = 0.35;
const CRUSH = 3;
// Spokes: how far each is turned from an even spread (in shares of the gap between them),
// and how far it wanders sideways, in screen heights, with a kink every KINK screen heights
// along it. The shortest spoke is SHORTEST of the crack's reach.
const SPOKE_JITTER = 0.55;
const WANDER = 0.009;
const KINK = 0.045;
const SHORTEST = 0.45;
// Forks: the share of spokes that fork, where along the spoke the fork leaves it (shares of
// the spoke's length), the angle it leaves at (radians) and how long it runs (shares of
// the spoke's length).
const FORKS = 0.6;
const FORK_AT = [0.3, 0.65];
const FORK_ANGLE = [0.3, 0.6];
const FORK_LENGTH = [0.2, 0.45];
// How far the shards nearest the point shift what is behind them, in CSS pixels, and how far
// they are tilted, in radians. A shard splits colour as a prism would: red goes this much
// further than the shift, blue this much less.
const SHIFT = 7;
const TILT = 0.014;
const SPLIT = 0.18;
// Crack lines: half their width in CSS pixels at the point and at a spoke's tip, how much
// they shade what is behind them (more on a light palette), and how brightly they shine:
// always a little, and in full where they face the light.
const WIDTH = [0.9, 0.35];
const SHADE = [0.35, 0.8];
const SHINE = 0.14;
const CATCH = 0.95;
// A faint glow either side of a crack, its reach in CSS pixels and its strength; the frosted
// look of the crushed glass; how much the reflection of one shard of the web differs from
// the next.
const GLOW_PX = 1.5;
const GLOW = 0.035;
const FROST = 0.2;
const SHEEN = 0.02;
// The light the cracks catch turns this many radians a second, faster with fuller music.
const WANDER_LIGHT = 0.11;
// The colour of the light caught in the glass, a little cool.
const GLASS_LIGHT = [0.92, 0.96, 1];

const TAU = Math.PI * 2;
const hash = (a, b) => rand(vec2(a, b));

export default {
  name: 'cracked',
  build: (context) => {
    const { colour, uv, resolution, pixelRatio, light, signals } = context;
    const treble = signal(signals, 'treble');
    const ground = groundOf(context);
    const aspect = resolution.x.div(resolution.y);
    const calm = uniform(0);
    // Where the light comes from, as an angle on the screen.
    const turn = uniform(0.6);

    // Each strike: where it landed (screen uv), its age in seconds and its seed; and its
    // reach (screen heights), number of spokes, number of rings, and 1 if it never heals.
    const make = (x, y, age, seed, reach, spokes, rings, lasting) => ({
      where: uniform(new Vector4(x, y, age, seed)),
      form: uniform(new Vector4(reach, spokes, rings, lasting)),
    });
    const strikes = Array.from({ length: STRIKES }, () => make(0.5, 0.5, 99, 1, 0, 8, 3, 0));
    const all = [make(OLD.at[0], OLD.at[1], 99, OLD.seed, OLD.reach, OLD.spokes, OLD.rings, 1), ...strikes];

    const lamp = vec3(...GLASS_LIGHT);
    const towardLight = vec2(cos(turn), sin(turn));
    const px = resolution.y;

    // The glass at screen point `at`: how far it moves what is behind it (screen uv), how much
    // its crack lines shade it, and the light it adds.
    const fieldAt = Fn(([at]) => {
      const p = vec2(at.x.mul(aspect), at.y);
      // Summed over every crack: how far the shards shift what is behind them (screen
      // heights) and how their reflections differ; the strongest crack line here, how
      // brightly it shines, the glow round the cracks and the crushed glass's frost.
      const shift = vec2(0).toVar();
      const sheen = float(0).toVar();
      const cover = float(0).toVar();
      const bright = float(0).toVar();
      const glow = float(0).toVar();
      const frost = float(0).toVar();

      for (const { where, form } of all) {
        const q = p.sub(vec2(where.x.mul(aspect), where.y));
        const r = length(q).max(1e-5);
        const age = where.z;
        const seed = where.w;
        const reach = form.x;
        const lasting = form.w;
        const life = max(float(1).sub(smoothstep(HOLD, HOLD + HEAL, age)), lasting);
        If(r.lessThan(reach).and(life.greaterThan(0)), () => {
          const spokes = form.y;
          const rings = form.z;
          // A crack runs out from the point; with less motion asked for it fades in instead.
          const grown = mix(smoothstep(0, GROW, age), float(1), calm);
          const shown = mix(float(1), smoothstep(0, CALM_IN, age), calm);
          // How far the broken glass reaches now: out to the crack's reach as it runs, and
          // back in towards the point as it heals.
          const extent = reach.mul(grown).mul(life).max(1e-4);
          const out = q.div(r);
          const angle = atan(q.y, q.x);
          const rot = hash(seed, 1.7);
          // Around the point in spoke gaps: spoke k stands near k, turned and wandering.
          const u = angle.div(TAU).add(0.5).mul(spokes).add(rot);
          const n = floor(u);
          // Where spoke k stands (in spoke gaps round the point) at distance `from` out from it.
          const spokeAt = (k, from = r) => {
            const own = mod(k, spokes);
            const turned = hash(own, seed).sub(0.5).mul(SPOKE_JITTER);
            const t = from.div(KINK).add(hash(own, seed.add(3.1)).mul(13));
            const i = floor(t);
            const a = hash(own.mul(13.1).add(i), seed.add(7.7));
            const b = hash(own.mul(13.1).add(i).add(1), seed.add(7.7));
            // Sideways by a few pixels whatever the distance, so far out a spoke runs nearly
            // straight with small kinks, as a crack in glass does.
            const sideways = mix(a, b, fract(t)).sub(0.5).mul(WANDER).mul(spokes).div(from.max(0.03).mul(TAU));
            return k.add(turned).add(sideways.mul(smoothstep(0, 0.04, from)));
          };
          const angleOf = (at) => at.sub(rot).div(spokes).sub(0.5).mul(TAU);
          const a = spokeAt(n);
          const b = spokeAt(n.add(1));
          const sector = u.lessThan(a).select(n.sub(1), u.greaterThanEqual(b).select(n.add(1), n));
          const toA = abs(u.sub(a));
          const toB = abs(u.sub(b));
          const nearK = toA.lessThan(toB).select(n, n.add(1));
          const nearest = mod(nearK, spokes);
          const gap = min(toA, toB).mul(TAU).div(spokes);
          const spokeOff = r.mul(sin(min(gap, Math.PI / 2)));
          const length_ = mix(SHORTEST, 1, hash(nearest, seed.add(5.3))).mul(extent);
          const tip = r.div(length_.max(1e-4));
          const spokeHalf = mix(WIDTH[0], WIDTH[1], clamp(tip, 0, 1)).mul(pixelRatio);
          const spokeLine = clamp(spokeHalf.add(0.5).sub(spokeOff.mul(px)), 0, 1).mul(float(1).sub(smoothstep(0.6, 1, tip)));

          // The nearest spoke's fork, if it has one: a straight hairline leaving it partway
          // along. Only worked out where it may be.
          const forkFrom = mix(FORK_AT[0], FORK_AT[1], hash(nearest, seed.add(47))).mul(length_);
          const forkSpan = mix(FORK_LENGTH[0], FORK_LENGTH[1], hash(nearest, seed.add(61))).mul(length_);
          const forks = hash(nearest, seed.add(43)).lessThan(FORKS);
          const forkLine = float(0).toVar();
          const forkOff = float(1).toVar();
          If(forks.and(r.greaterThan(forkFrom.mul(0.8))).and(r.lessThan(forkFrom.add(forkSpan))), () => {
            const forkAngle = angleOf(spokeAt(nearK, forkFrom));
            const forkSide = hash(nearest, seed.add(53)).lessThan(0.5).select(float(-1), float(1));
            const heading = forkAngle.add(forkSide.mul(mix(FORK_ANGLE[0], FORK_ANGLE[1], hash(nearest, seed.add(59)))));
            const forkRun = vec2(cos(heading), sin(heading));
            const fromFork = q.sub(vec2(cos(forkAngle), sin(forkAngle)).mul(forkFrom));
            const alongFork = clamp(dot(fromFork, forkRun), 0, forkSpan);
            forkOff.assign(length(fromFork.sub(forkRun.mul(alongFork))));
            forkLine.assign(clamp(float(WIDTH[1]).mul(pixelRatio).add(0.5).sub(forkOff.mul(px)), 0, 1).mul(float(1).sub(smoothstep(0.4, 1, alongFork.div(forkSpan.max(1e-5))))));
          });
          const spokeCover = max(spokeLine, forkLine);

          // Rings: across each gap between spokes a ring is a straight chord, so the web is
          // made of flat-sided cells, each ring a little in or out of its neighbours. Beyond
          // the web every gap is one big shard (the outermost zone); inside the first ring
          // (zone -1) the glass is crushed.
          const own = mod(sector, spokes);
          const middle = sector.add(0.5).sub(rot).div(spokes).sub(0.5).mul(TAU);
          const zone = rings.sub(1).toVar();
          const ring = float(-1).toVar();
          const ringCover = float(0).toVar();
          const toRing = float(1).toVar();
          const web = pow(float(RING_STEP), rings).mul(RING0 * (1 + RING_JITTER));
          If(r.lessThan(web), () => {
            const along = r.mul(cos(angle.sub(middle))).max(1e-5);
            const ringAt = (k) => pow(float(RING_STEP), k).mul(RING0).mul(hash(own.mul(7.1).add(k), seed.add(11)).sub(0.5).mul(RING_JITTER).add(1));
            const j = floor(log(along.div(RING0)).div(Math.log(RING_STEP)));
            const inner = ringAt(j);
            const outer = ringAt(j.add(1));
            zone.assign(clamp(along.lessThan(inner).select(j.sub(1), along.greaterThanEqual(outer).select(j.add(1), j)), -1, rings.sub(1)));
            const toInner = abs(along.sub(inner));
            const toOuter = abs(along.sub(outer));
            ring.assign(toInner.lessThan(toOuter).select(j, j.add(1)));
            // A ring only spans the gap between spokes that have run out past it.
            const ringed = ring.greaterThanEqual(0).and(ring.lessThan(rings)).and(r.lessThan(length_.mul(0.7)));
            const ringHalf = float(WIDTH[1] + 0.15).mul(pixelRatio);
            toRing.assign(ringed.select(min(toInner, toOuter), float(1)));
            ringCover.assign(clamp(ringHalf.add(0.5).sub(toRing.mul(px)), 0, 1).mul(life));
          });

          // Each shard shifts and tilts on its own, most near the point; the crushed glass in
          // the middle breaks into grains that each go their own way.
          const crushed = zone.lessThan(0);
          const grain = floor(q.mul(px).div(pixelRatio.mul(CRUSH)));
          const shard = crushed.select(grain.x.mul(0.37).add(grain.y.mul(1.91)), own.add(zone.mul(17.3)));
          const push = hash(shard, seed.add(19)).sub(0.5).mul(2);
          const tilt = hash(shard, seed.add(23)).sub(0.5).mul(2);
          const near = clamp(float(1).sub(r.div(extent)), 0, 1);
          const settled = near.mul(near.sqrt()).mul(shown);
          const step = pixelRatio.div(px);
          shift.addAssign(out.mul(push.mul(SHIFT)).mul(step).add(vec2(q.y.negate(), q.x).mul(tilt.mul(TILT))).mul(settled));
          // The shards of the web are flat, so each reflects the room evenly, a little more
          // or less than its neighbours; the big shards beyond the web show none of it.
          const webbed = zone.lessThan(rings.sub(1)).select(float(1), float(0)).mul(smoothstep(0, 0.3, near));
          sheen.addAssign(hash(shard, seed.add(29)).sub(0.5).mul(SHEEN).mul(webbed).mul(life).mul(shown));

          // The light catches a crack where its broken face turns towards it: a spoke's face
          // runs along it, a ring's across the gap it spans.
          const spokeFace = abs(out.y.mul(towardLight.x).sub(out.x.mul(towardLight.y)));
          const ringFace = abs(cos(middle).mul(towardLight.x).add(sin(middle).mul(towardLight.y)));
          const isSpoke = spokeCover.greaterThanEqual(ringCover);
          const face = isSpoke.select(spokeFace, ringFace);
          // Some cracks are cleaner breaks than others and shine more.
          const clean = isSpoke.select(hash(nearest, seed.add(37)), hash(own.add(ring.mul(5.7)), seed.add(41))).mul(0.6).add(0.4);
          const line = max(spokeCover, ringCover).mul(shown);
          cover.assign(max(cover, line));
          bright.assign(max(bright, line.mul(clean).mul(float(SHINE).add(pow(face, 6).mul(CATCH)))));
          const off = min(min(spokeOff, forkOff), toRing).mul(px).div(pixelRatio);
          glow.assign(max(glow, exp(off.div(GLOW_PX).negate()).mul(life).mul(shown).mul(float(1).sub(smoothstep(0.7, 1, tip)))));
          frost.assign(max(frost, crushed.select(float(1), float(0)).mul(life).mul(shown).mul(hash(shard, seed.add(31)).mul(0.6).add(0.4))));
        });
      }

      const moved = shift.div(vec2(aspect, 1));
      const shade = cover.mul(mix(SHADE[0], SHADE[1], light));
      const shine = bright.mul(treble.mul(0.6).add(1)).mul(mix(1, 0.3, light)).add(glow.mul(GLOW)).add(frost.mul(FROST)).add(sheen);
      return vec4(moved, shade, shine);
    });

    // The glass, as `fieldAt` gives it at `at`, over a picture read by `read(point)`.
    const glassOver = (field, read, at) => {
      const moved = field.xy;
      const seen = vec3(read(at.add(moved.mul(1 + SPLIT))).r, read(at.add(moved)).g, read(at.add(moved.mul(1 - SPLIT))).b);
      return max(seen.mul(float(1).sub(field.z)).add(lamp.mul(field.w)), vec3(0));
    };

    // Alone, the picture works the glass out as it is drawn. With another filter after this
    // one the ground is asked for too, while the filters are put together and before the
    // picture's shader is built; then the glass is worked out once a frame into a texture as
    // large as the screen (so the crack lines stay sharp), and the picture and the ground
    // both read it, rather than each doing every crack's sums.
    let fieldMap = null;
    const texelOf = (at) => ivec2(clamp(floor(at.mul(resolution)), vec2(0), resolution.sub(1)));
    const picture = (point) => colour.sample(point).rgb;
    const output = handOn(Fn(() => vec4(glassOver(fieldMap ? fieldMap.load(texelOf(uv)) : fieldAt(uv), picture, uv), 1))(), (at) => {
      fieldMap ??= rtt(fieldAt(targetUV()), null, null, { type: HalfFloatType });
      return glassOver(fieldMap.load(texelOf(at)), ground, at);
    });

    const struck = onsetOf('hit');
    const dropped = onsetOf('drop');
    let since = Infinity;
    function strike(hard, drop) {
      // The slot that healed longest ago, if any has.
      const free = strikes.filter((s) => s.where.value.z >= HOLD + HEAL).sort((x, y) => y.where.value.z - x.where.value.z)[0];
      if (!free) return;
      // The place farthest from every crack still showing, of a few picked at random.
      const wide = resolution.value.x / Math.max(resolution.value.y, 1);
      const showing = all.filter((s) => s.form.value.w > 0.5 || s.where.value.z < HOLD + HEAL);
      let best = null;
      let far = -1;
      for (let i = 0; i < 6; i++) {
        const x = 0.1 + Math.random() * 0.8;
        const y = 0.12 + Math.random() * 0.76;
        const d = Math.min(...showing.map((s) => Math.hypot((x - s.where.value.x) * wide, y - s.where.value.y)));
        if (d > far) {
          far = d;
          best = [x, y];
        }
      }
      const reach = (REACH[0] + (REACH[1] - REACH[0]) * Math.min(Math.max((hard - 0.6) / 0.4, 0), 1)) * (drop ? DROP_REACH : 1);
      free.where.value.set(best[0], best[1], 0, 1 + Math.floor(Math.random() * 90));
      free.form.value.set(reach, (drop ? 10 : 7) + Math.floor(Math.random() * 4), drop ? 5 : 3 + Math.floor(Math.random() * 2), 0);
      since = 0;
    }

    function frame({ dt, shared }) {
      const s = shared.signals;
      calm.value = (shared.still?.value ?? 0) > 0.5 ? 1 : 0;
      for (const { where } of strikes) where.value.z = Math.min(where.value.z + dt, 99);
      since += dt;
      const level = s.level?.value ?? 0;
      turn.value = (turn.value + dt * WANDER_LIGHT * (0.5 + level)) % TAU;
      // Both are asked every frame, so each knows when its signal last rose.
      const hit = struck(s);
      const drop = dropped(s);
      if ((hit || drop) && (since >= GAP || drop)) strike(Math.max(s.hit?.value ?? 0, drop ? 1 : 0), drop);
    }

    return { output, frame, dispose: () => fieldMap?.dispose() };
  },
};
