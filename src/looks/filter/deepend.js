// The picture seen under water, at the bottom of a swimming pool: a wobbling net of caustic
// light lies over everything in it, the water swallows what is further off, and shafts of
// light slant down through it. Where nothing stands and the eye looks down, the tiled
// floor of the pool. Sunlit and bright on a light palette, a night swim lit from below on a
// dark one. The light swirls harder with the bass, and each beat sends a ring out across
// the floor. As the first filter it is given the scene's depth, and lays the light on each
// thing where it stands; after another filter it goes by the picture alone, and lays the
// light as if everything stood on the floor.
import { clamp, cross, dFdx, dFdy, exp, float, floor, int, max, mix, mx_noise_float, mx_worley_noise_vec2, smoothstep, step, uniform, vec2, vec3, vec4 } from 'three/tsl';
import { floorHit, follow, gridLine, hash21 } from '../lib/backdrop-kit.js';
import { groundOf, handOn } from '../lib/filter-ground.js';
import { standoutOf } from '../lib/filter-kit.js';
import { sightOf, weatherOf } from '../lib/filter-weather.js';

// How quickly the water swallows the floor further off (per world unit), how quickly and
// how far it swallows anything standing in it, and how much of what is behind everything
// shows through above the floor's far edge.
const MURK = 0.03;
const THINGS = [0.02, 0.75];
const BEYOND = 0.25;
// How quickly the light on things fades with distance (per world unit), and how much it
// brightens them on a dark palette and a light one.
const FADING = 0.015;
const BRIGHT = [1, 0.5];

export default {
  name: 'deepend',
  build: (context) => {
    const { colour, uv, background, stops, light, camera, ridge, signals, time } = context;
    const swirl = uniform(0.3);
    const swim = uniform(0);
    const weather = weatherOf(context);
    const ground = groundOf(context);
    const spacing = ridge?.u.spacing ?? float(0.3);
    const front = ridge ? ridge.rowAt(int(1)).z : float(0);

    // Sunlit by day: pale aqua, bright light. By night: deep teal, light from below.
    const water = mix(stops[0], vec3(0.25, 0.7, 0.8), 0.5);
    const sun = mix(vec3(1, 0.98, 0.9), stops[1], 0.15);
    const deep = mix(mix(background, water, 0.35).mul(0.35), mix(background, water, 0.5).mul(0.8), light);

    // The caustic net at the world point whose x and z are `P`, `distance` from the eye:
    // two nets of light drifting across each other, bent by the moving water, so their
    // straight edges curve and pinch. A ring runs out from the front of the ridge after
    // each beat.
    const since = signals.sinceBeat;
    const netAt = (P, distance, fading = 0.035) => {
      const warp = vec2(mx_noise_float(vec3(P.mul(0.55), swim)), mx_noise_float(vec3(P.mul(0.55).add(9), swim))).mul(swirl.mul(1.8));
      const a = mx_worley_noise_vec2(P.mul(1.1).add(warp).add(vec2(swim.mul(0.4), 0)));
      const b = mx_worley_noise_vec2(P.mul(1.45).sub(warp.mul(0.8)).add(vec2(0, swim.mul(0.5))));
      const out = vec2(P.x, P.y.sub(front)).length();
      const ring = exp(out.sub(since.mul(9)).div(0.8).pow(2).negate()).mul(exp(since.mul(-1.4)));
      // Where the two nets cross the light gathers brightest.
      const strands = smoothstep(0, 0.16, a.y.sub(a.x)).oneMinus().add(smoothstep(0, 0.13, b.y.sub(b.x)).oneMinus());
      return strands.mul(0.55).pow(1.4).mul(1.7).mul(ring.mul(0.8).add(1)).mul(exp(distance.mul(-fading)));
    };

    // Shafts of light slanting down through the water, fixed to the way they are seen, so
    // they hold still as the camera turns.
    const shaftsAt = (turn, rise) => mx_noise_float(vec2(turn.mul(6.25).add(rise.mul(3)), time.mul(0.04))).mul(0.5).add(0.5).pow(4)
      .mul(smoothstep(-0.25, 0.35, rise)).mul(0.12);

    // What is seen where nothing stands, at screen point `at` with `behind` there: the
    // tiled floor where the eye looks down at it, the water further off, and what is
    // behind everything only faintly through it.
    const emptyAt = (at, behind, turn = weather.turn, rise = weather.rise) => {
      const hit = floorHit(vec2(at.x, at.y.oneMinus()), camera, 0);
      const P = hit.point.xz;
      // Tiles four rows wide, a line of grout under every fourth row.
      const tile = spacing.mul(4);
      const on = vec2(P.x.div(tile), P.y.sub(front).div(tile));
      const grout = max(gridLine(on.x, 1.4), gridLine(on.y, 1.4));
      const shade = hash21(floor(on)).mul(0.06).add(0.97);
      const net = netAt(P, hit.distance);
      const dayTiles = mix(mix(background, water, 0.45), water.mul(0.55), grout.mul(0.5)).mul(shade);
      const nightTiles = mix(mix(background, water, 0.3).mul(0.55), background.mul(0.25), grout.mul(0.6)).mul(shade);
      const lit = mix(nightTiles.add(water.mul(net.mul(0.35))), dayTiles.add(sun.mul(net.mul(0.32))), light);
      const far = mix(deep, behind, BEYOND);
      const seen = mix(far, lit, exp(hit.distance.mul(-MURK)).mul(hit.down.select(1, 0)));
      return clamp(seen.add(sun.mul(shaftsAt(turn, rise))), 0, 4);
    };

    // Where something stands: the light on it, and the water between it and the eye.
    const behind = ground(uv);
    const standout = standoutOf(background, stops);
    let empty;
    let distance;
    let P;
    let facing = float(1);
    if (weather.first) {
      empty = step(0.999999, context.depth.sample(uv).r);
      distance = weather.seen;
      const point = camera.position.add(weather.ray.mul(distance));
      P = point.xz;
      // The light falls from above, so it lies brightest on what faces up.
      const normal = cross(dFdx(point), dFdy(point));
      facing = mix(0.45, 1, smoothstep(0.2, 0.8, normal.y.abs().div(normal.length().max(1e-6))));
    } else {
      empty = float(1).sub(smoothstep(0.02, 0.1, standout(colour.rgb, behind)));
      const hit = floorHit(vec2(uv.x, uv.y.oneMinus()), camera, 0);
      distance = hit.down.select(hit.distance, float(40));
      P = hit.point.xz;
    }
    const net = netAt(P, distance, FADING).mul(facing);
    const thing = colour.rgb.mul(net.mul(mix(BRIGHT[0], BRIGHT[1], light)).add(1)).add(mix(water, sun, light).mul(net.mul(0.06)));
    const murk = float(1).sub(exp(distance.mul(-THINGS[0])));
    const under = mix(thing, deep, murk.mul(THINGS[1])).add(sun.mul(shaftsAt(weather.turn, weather.rise).mul(murk.mul(0.6).add(0.4))));
    const output = vec4(mix(clamp(under, 0, 4), emptyAt(uv, behind), empty), 1);

    function frame({ dt, shared }) {
      const s = shared.signals;
      swirl.value = follow(swirl.value, 0.25 + 0.6 * (s.bass?.value ?? 0), dt, 0.6);
      swim.value += dt * (0.12 + 0.25 * (s.energy?.value ?? 0.5));
    }

    // A filter after this one sees the floor of the pool and the water as what is behind
    // the ridge.
    const groundAfter = (at) => {
      const sight = sightOf(at, camera);
      return emptyAt(at, ground(at), sight.turn, sight.rise);
    };
    return { output: handOn(output, groundAfter), frame };
  },
};
