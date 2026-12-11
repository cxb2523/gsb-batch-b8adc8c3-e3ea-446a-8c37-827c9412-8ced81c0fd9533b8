// Motocross riders on the track: each a small rider standing on the pegs of a dirt bike,
// in colours of its own, who keeps about a lane of its own, drifting and weaving to
// either side of it, and faces up the track, into the bumps that come at it. A bike is
// carried up by the ground under its wheels, pitching and tilting with its slopes, and is
// thrown clear of it off the top of a rise, nose up, to fly straight on and come down
// nose first on its springs. They
// touch nothing but the ground; each shades the ground under it, and its rear wheel throws
// up dirt.
import { BoxGeometry, BufferAttribute, CylinderGeometry, Group, IcosahedronGeometry, Quaternion, Vector3 } from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { attribute, float, instanceIndex, mix, select, varying, vec3 } from 'three/tsl';
import { copies, heightAt, shiny } from '../lib/object-kit.js';

// A bike is drawn this many world units to one of its own, in which its wheels are
// `WHEEL` in radius and `BASE` apart.
const SIZE = 1.1;
const WHEEL = 0.31;
const BASE = 1.4;
// Each rider: its lane, as a share of the way from the middle of the ridge to its end;
// how far back from the camera's end of the ridge it rides, in world units; how far it
// gains and falls back from there, and how many seconds one such round takes; and how far
// it drifts to either side of its lane, as a share of the same, and the seconds one
// drift there and back takes.
const RIDERS = [
  { lane: -0.2, back: 9, gains: 3, round: 11, drifts: 0.125, across: 7.3 },
  { lane: 0.22, back: 15, gains: 5, round: 17, drifts: 0.15, across: 9.1 },
  { lane: -0.56, back: 20, gains: 4, round: 13, drifts: 0.11, across: 6.1 },
  { lane: 0.58, back: 11, gains: 3, round: 19, drifts: 0.11, across: 8.3 },
  { lane: 0, back: 26, gains: 4, round: 23, drifts: 0.16, across: 10.7 },
];
// On top of its drift a rider weaves: this share as far, in this share of the time.
const WEAVES = { far: 0.35, round: 0.37 };
// A rider steers only on the ground, where it is held to its drift on a spring, this stiff
// and damped like this (a second squared, a second); in the air it goes on as straight
// as it took off. It keeps this far inside the ridge's two sides, in world units.
const STEERING = [30, 11];
const BESIDE = 1;
// A rider keeps this far inside the ridge's two ends along world z, in world units.
const INSIDE = 3;
// How heavy a bike is, in world units a second squared, and the fastest it ever leaves the
// ground, in world units a second.
export const GRAVITY = 34;
export const FASTEST = 13;
// A bike turns about each of its three axes on a spring, towards where it should be: how
// stiff the spring is and how it is damped (a second squared, a second), on the ground,
// where it is a little loose, so the bike rocks as it settles; for its pitch in the air;
// and for its roll and yaw there.
const TURNS = { ground: [230, 15], flight: [120, 12], air: [60, 9] };
// Pitch. On the ground a bike lies along the slope under its wheels, never steeper than
// `STEEPEST` radians, and a beat lifts its front wheel, at `WHEELIE` radians a second.
// Leaving the ground throws its nose up, at up to `LIFTS` radians a second off the fastest
// jump. In the air its nose follows its flight, up as it rises and down as it falls,
// `NOSE_FOLLOWS` times over, and never further down than `NOSE_DOWN` radians.
const STEEPEST = 1;
const WHEELIE = 3.4;
const LIFTS = 3;
const NOSE_FOLLOWS = 1.8;
const NOSE_DOWN = 0.55;
// Roll. On the ground a bike stands square to the slope across it, read this far to
// either side of it in its own units, this share of the way and no further than this many
// radians; and it banks into its drift, by this many radians for each world unit a second.
const ACROSS = 0.3;
const TILTS = 0.7;
const TILTED = 0.42;
const BANKS = 0.14;
// Yaw. A bike points the way it is drifting, this many times over, and no further than
// this many radians.
const STEERS = 2.5;
const STEERED = 0.2;
// In the air a bike is held upright and pointing as it took off. Now and then, off a jump
// that lasts at least `least` seconds, its rider throws it over a little and brings it
// back before landing: one such jump in `every`, this far about its length and about its
// upright, in radians, off the fastest jump and less off slower ones.
const WHIP = { roll: 0.32, yaw: 0.14, least: 0.5, every: 4 };
// The springs: how fast the bike starts to sink on its wheels for each world unit a second
// it lands at, in its own units a second; how stiff the springs are and how they are
// damped (a second squared, a second); how far they can go either way, in the bike's own
// units; and how far the wheels hang down in the air.
const SINKS = 0.1;
const SPRING = 150;
const DAMPING = 13;
const TRAVEL = 0.16;
const HANGS = 0.07;
// A rider's shade on the ground: a ball over each wheel of this radius, as a share of the
// bike's size.
const SHADE = 0.42;
// The dirt a rear wheel throws up: a rider has this many clods at most, each this big at
// first, in world units, and gone in this many seconds. One is thrown every so many
// seconds while the wheel is on the ground, and this many at once where it lands: back
// down the track at these shares of the speed the ground passes at, up at these speeds
// and out to either side at up to this one, in world units a second.
const CLODS = 12;
const CLOD = { size: 0.28, lasts: 0.6, every: 0.06, landing: 5, back: [0.15, 0.5], up: [3.5, 8], out: 2 };
const EARTH = [0.27, 0.17, 0.09];
// How quickly a rider grows into the scene and shrinks out of it, as a share of the way a
// second.
const GROWS = 2.5;
// The paint, by a part's number: the frame, the seat and tyres, the plates, the exhaust
// and the spokes.
const FRAME = [0.2, 0.2, 0.22];
const BLACK = [0.035, 0.035, 0.04];
const PLATE = [0.94, 0.93, 0.88];
const STEEL = [0.66, 0.67, 0.7];
// A rider's trousers are its bike's colour, this much darkened.
const TROUSERS = 0.45;

// The geometry `geometry` as part number `part`, in flat faces.
function as(part, geometry) {
  const flat = geometry.index ? geometry.toNonIndexed() : geometry;
  if (flat !== geometry) geometry.dispose();
  flat.deleteAttribute('uv');
  flat.computeVertexNormals();
  flat.setAttribute('part', new BufferAttribute(new Float32Array(flat.getAttribute('position').count).fill(part), 1));
  return flat;
}

const UPRIGHT = new Vector3(0, 1, 0);

// A rod `thick` through, of `sides` sides, from the point `from` to the point `to`.
function rod(from, to, thick, sides = 5) {
  const a = new Vector3(...from);
  const way = new Vector3(...to).sub(a);
  const long = way.length();
  return new CylinderGeometry(thick, thick, long, sides)
    .applyQuaternion(new Quaternion().setFromUnitVectors(UPRIGHT, way.clone().normalize()))
    .translate(a.x + way.x / 2, a.y + way.y / 2, a.z + way.z / 2);
}

// A box of the size `size` with its middle at `at`, tipped `tip` radians nose down.
const box = (size, at, tip = 0) => new BoxGeometry(...size).rotateX(tip).translate(...at);

// Whatever `make(side)` gives for the left side and for the right.
const both = (make) => [make(-1), make(1)];

// One geometry of the parts `parts`.
function joined(parts) {
  const whole = mergeGeometries(parts);
  for (const part of parts) part.dispose();
  return whole;
}

// The bike and its rider, standing on the origin and facing along z, without the wheels.
// Its parts are numbered: 0 the bike's plastics, 1 its frame, 2 its seat, 3 its plates,
// 4 its exhaust, 5 the rider's jersey, 6 trousers, 7 helmet, 8 goggles, boots and gloves.
function bike() {
  const front = [0, WHEEL, BASE / 2];
  const rear = [0, WHEEL, -BASE / 2];
  const parts = [
    // The engine and the frame round it, the tank, the seat and the two mudguards.
    as(1, box([0.17, 0.3, 0.46], [0, 0.5, 0.02])),
    as(0, box([0.22, 0.2, 0.44], [0, 0.8, 0.14], 0.12)),
    as(2, box([0.19, 0.08, 0.62], [0, 0.82, -0.36], -0.06)),
    as(0, box([0.17, 0.05, 0.44], [0, 0.84, -0.78], -0.3)),
    as(0, box([0.15, 0.045, 0.52], [0, 0.7, 0.72], 0.16)),
    // The number plates, one on the front and one on each side.
    as(3, box([0.22, 0.24, 0.03], [0, 0.98, 0.55], -0.4)),
    ...both((side) => as(3, box([0.03, 0.2, 0.28], [side * 0.105, 0.7, -0.42]))),
    // The forks, the bars, the arm the rear wheel swings on and the exhaust.
    ...both((side) => as(1, rod([side * 0.09, front[1], front[2]], [side * 0.09, 1.04, 0.42], 0.028))),
    as(1, rod([-0.33, 1.1, 0.4], [0.33, 1.1, 0.4], 0.022)),
    ...both((side) => as(1, rod([side * 0.08, 0.44, -0.14], [side * 0.08, rear[1], rear[2]], 0.03))),
    as(4, rod([0.12, 0.52, -0.1], [0.14, 0.76, -0.82], 0.04)),
    // The rider, standing on the pegs and leaning over the bars: boots, legs, body, arms,
    // gloves, and a helmet with a peak, a chin bar and goggles.
    ...both((side) => as(8, box([0.11, 0.24, 0.27], [side * 0.15, 0.52, -0.04]))),
    ...both((side) => as(6, rod([side * 0.15, 0.62, -0.06], [side * 0.16, 0.98, 0.1], 0.062))),
    ...both((side) => as(6, rod([side * 0.16, 0.98, 0.1], [side * 0.1, 1.26, -0.26], 0.07))),
    as(5, box([0.36, 0.52, 0.22], [0, 1.47, -0.12], 0.62)),
    ...both((side) => as(5, rod([side * 0.2, 1.64, 0.02], [side * 0.31, 1.4, 0.2], 0.052))),
    ...both((side) => as(5, rod([side * 0.31, 1.4, 0.2], [side * 0.29, 1.13, 0.39], 0.046))),
    ...both((side) => as(8, box([0.09, 0.08, 0.1], [side * 0.29, 1.11, 0.4]))),
    as(7, new IcosahedronGeometry(0.175, 1).translate(0, 1.86, 0.13)),
    as(7, box([0.2, 0.1, 0.16], [0, 1.77, 0.27])),
    as(7, box([0.23, 0.022, 0.2], [0, 1.96, 0.3], 0.12)),
    as(8, box([0.2, 0.08, 0.04], [0, 1.865, 0.295])),
  ];
  return joined(parts);
}

// A wheel, turning about the origin on an axle along x: a knobbly tyre (part 0) on spokes
// (part 1).
function wheel() {
  const across = (geometry) => geometry.rotateZ(Math.PI / 2);
  return joined([
    as(0, across(new CylinderGeometry(WHEEL, WHEEL, 0.11, 12))),
    as(1, across(new CylinderGeometry(0.1, 0.1, 0.14, 6))),
    ...[0, 1, 2].map((n) => as(1, box([0.125, WHEEL * 1.56, 0.035], [0, 0, 0]).rotateX((n / 3) * Math.PI))),
  ]);
}

// Moves a bike on by `step` seconds, over ground that is now `ground` high under it. The
// bike is `{ high, rising, aloft, ground }`: how high the line under its wheels is and how
// fast that is rising, whether it is in the air, and how high the ground was when last
// looked at (all null or false at first). On the ground it goes where the ground does,
// and is thrown clear of it where the ground stops rising as fast as a thing thrown up
// would; in the air it falls, and lands where the ground meets it. Gives the speed it
// landed at, in world units a second, or null if it did not land.
export function ride(bike, ground, step) {
  const lifting = bike.ground === null || bike.ground === undefined ? 0 : (ground - bike.ground) / step;
  bike.ground = ground;
  if (bike.high === null || bike.high === undefined) Object.assign(bike, { high: ground, rising: 0, aloft: false });
  if (bike.aloft) {
    bike.rising -= GRAVITY * step;
    bike.high += bike.rising * step;
    if (bike.high > ground) return null;
    const hit = Math.max(lifting - bike.rising, 0);
    Object.assign(bike, { high: ground, rising: lifting, aloft: false });
    return hit;
  }
  const thrown = Math.min(bike.rising, FASTEST) - GRAVITY * step;
  if (thrown > 0 && thrown > lifting) Object.assign(bike, { aloft: true, rising: thrown, high: bike.high + thrown * step });
  else Object.assign(bike, { high: ground, rising: lifting });
  return null;
}

export default {
  name: 'riders',
  most: RIDERS.length,
  needs: 'surface',
  build: (o) => {
    // Which rider a point is of, and which part of it.
    const which = varying(float(instanceIndex));
    const rider = (i) => which.greaterThan(i - 0.5).and(which.lessThan(i + 0.5));
    const part = attribute('part', 'float');
    const is = (n) => part.greaterThan(n - 0.5).and(part.lessThan(n + 0.5));
    // Each rider's own colour, for the bike's plastics and the helmet, and a second for
    // the jersey.
    const [a, b, c] = o.stops;
    const pale = vec3(...PLATE);
    const own = select(rider(0), c, select(rider(1), a, select(rider(2), b, select(rider(3), pale, mix(a, c, 0.5)))));
    const second = select(rider(0), pale, select(rider(1), c, select(rider(2), pale, select(rider(3), b, a))));
    const colour = select(is(0).or(is(7)), own, select(is(1), vec3(...FRAME), select(is(3), pale, select(is(4), vec3(...STEEL), select(is(5), second, select(is(6), own.mul(TROUSERS), vec3(...BLACK)))))));
    const bikes = copies(o, bike(), shiny(o, { colour, gloss: 0 }), RIDERS.length);
    const wheels = copies(o, wheel(), shiny(o, { colour: select(is(0), vec3(...BLACK), vec3(...STEEL)), gloss: 0 }), RIDERS.length * 2);
    const clods = copies(o, new IcosahedronGeometry(0.5, 0), shiny(o, { colour: vec3(...EARTH), gloss: 0 }), RIDERS.length * CLODS);

    // Each rider: how much of it is shown; how high the ground line under its wheels is
    // drawn and how fast that is moving; whether it is in the air, and if so its flight
    // (the seconds it has lasted and is to last, and which way and how far the bike is
    // thrown over in it); its pitch, roll and yaw, in radians, and how fast each is
    // turning; how far it has sunk on its springs and how fast it is sinking; how far its
    // wheels have turned; where the ground was when last looked at; and the shade under
    // each wheel.
    const riding = RIDERS.map(() => ({
      shown: 0, high: null, rising: 0, aloft: false, flight: null, sunk: 0, sinking: 0, turned: 0, ground: null,
      pitch: 0, pitching: 0, roll: 0, rolling: 0, yaw: 0, yawing: 0,
      // How far it is from the middle of its lane, in world units, and how fast it is
      // going sideways.
      off: null, across: 0,
      shades: [o.world.shadow(), o.world.shadow()],
      // Its clods: where each is, how it is moving and how old it is, in seconds; then
      // which is thrown next, and the seconds since the last was.
      clods: Array.from({ length: CLODS }, () => ({ x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, age: Infinity })),
      next: 0,
      since: 0,
    }));
    const between = ([from, to]) => from + (to - from) * Math.random();
    const still = new Quaternion();
    const nowhere = { x: 0, y: -1000, z: 0 };
    let count = 0;
    let clock = 0;

    // Turns `one`'s angle `name` towards `to` on a spring, `rate` being how fast it turns.
    const sprung = (one, name, rate, to, [stiff, damped], step) => {
      one[rate] += ((to - one[name]) * stiff - one[rate] * damped) * step;
      one[name] += one[rate] * step;
    };
    const within = (x, most) => Math.min(Math.max(x, -most), most);
    let beats = null;

    const lean = new Quaternion();
    const tilt = new Quaternion();
    const steer = new Quaternion();
    const ahead = new Vector3(0, 0, 1);
    const turn = new Quaternion();
    const spin = new Quaternion();
    const across = new Vector3(1, 0, 0);
    const about = new Quaternion();
    const at = new Vector3();
    const axle = new Vector3();

    return {
      object: new Group().add(bikes.mesh, wheels.mesh, clods.mesh),
      setCount(n) {
        count = Math.min(Math.max(Math.round(n), 0), RIDERS.length);
      },
      leaving: () => riding.some((one) => one.shown > 0),
      frame({ dt }) {
        const step = Math.min(Math.max(dt, 0), 0.05);
        clock += step;
        const { u, WIDTH, wide, LEAD } = o.ridge;
        // The riders face the way the rows come from, so the bumps come at them: towards
        // the camera where rows travel away from it, and away from it where they travel
        // towards it. Either way they ride at the camera's end of the ridge, where its
        // peaks are tallest.
        const away = u.flow.value < 0.5;
        const heading = away ? 1 : -1;
        const front = away ? 0 : LEAD;
        const deep = Math.max(Math.round(u.rows.value) - 1, 1) * u.spacing.value;
        const speed = u.speed.value * u.spacing.value;
        const half = (WIDTH * wide.value) / 2;
        const reach = (BASE / 2) * SIZE;
        turn.setFromAxisAngle(UPRIGHT, away ? 0 : Math.PI);
        const heard = o.signals.beats?.value ?? 0;
        const beat = beats !== null && heard !== beats;
        beats = heard;

        let last = 0;
        RIDERS.forEach((rider, i) => {
          const one = riding[i];
          const want = i < count ? 1 : 0;
          one.shown += (want - one.shown) * Math.min(step * GROWS, 1);
          if (Math.abs(want - one.shown) < 1e-3) one.shown = want;
          if (one.shown <= 0) {
            Object.assign(one, { high: null, ground: null, aloft: false, flight: null, rising: 0, sunk: 0, sinking: 0, pitch: 0, pitching: 0, roll: 0, rolling: 0, yaw: 0, yawing: 0, off: null, across: 0 });
            for (const shade of one.shades) shade.radius = 0;
            for (const clod of one.clods) clod.age = Infinity;
            return;
          }
          last = i + 1;
          let landed = false;

          // Where it rides: about its lane, drifting and weaving to either side of it while
          // it is on the ground and going straight on while it is in the air, and gaining
          // on its place and falling back again. `sideways` is how fast it is going
          // towards its own right, in world units a second.
          const drift = (clock / rider.across) * 2 * Math.PI + i * 1.9;
          const weave = drift / WEAVES.round + i * 2.4;
          const wanted = rider.drifts * half * (Math.sin(drift) + WEAVES.far * Math.sin(weave));
          const wantedRate = (rider.drifts * half * (Math.cos(drift) + (WEAVES.far / WEAVES.round) * Math.cos(weave)) * 2 * Math.PI) / rider.across;
          if (one.off === null) Object.assign(one, { off: wanted, across: wantedRate });
          if (!one.aloft) one.across += ((wanted - one.off) * STEERING[0] - (one.across - wantedRate) * STEERING[1]) * step;
          one.off += one.across * step;
          const widest = Math.max(half - BESIDE, 0);
          const x = within(rider.lane * half + one.off, widest);
          if (x !== rider.lane * half + one.off) Object.assign(one, { off: x - rider.lane * half, across: 0 });
          const sideways = heading * one.across;
          const behind = Math.min(Math.max(rider.back + rider.gains * Math.sin((clock / rider.round) * 2 * Math.PI + i * 2.4), INSIDE + reach), Math.max(deep - INSIDE - reach, INSIDE + reach));
          const z = front - behind;
          // The ground under its two wheels and to either side of it, and the slopes
          // along it and across it.
          const fore = heightAt(o, x, z + heading * reach);
          const hind = heightAt(o, x, z - heading * reach);
          const beside = ACROSS * SIZE;
          const ground = (fore + hind) / 2;
          const slope = Math.atan2(fore - hind, reach * 2);
          const camber = Math.atan2(heightAt(o, x + heading * beside, z) - heightAt(o, x - heading * beside, z), beside * 2);
          if (one.high === null) Object.assign(one, { high: ground, ground });
          if (step > 0) {
            const was = one.aloft;
            const hit = ride(one, ground, step);
            landed = hit !== null;
            if (landed) one.sinking += hit * SINKS;
            // A flight begins as it leaves the ground, nose thrown up: how long it is to
            // last, which way the bike points in it, and the whip thrown in it, if any.
            if (one.aloft && !was) {
              const long = (2 * one.rising) / GRAVITY;
              const fast = Math.min(one.rising / FASTEST, 1);
              const whipped = long >= WHIP.least && Math.random() * WHIP.every < 1;
              one.flight = { since: 0, long, yaw: one.yaw, whip: whipped ? (Math.random() < 0.5 ? -1 : 1) * fast : 0 };
              one.pitching += LIFTS * fast;
            }
            if (!one.aloft) one.flight = null;
            // Its pitch, roll and yaw.
            const going = Math.max(speed, 1);
            if (one.flight) {
              one.flight.since += step;
              const thrown = one.flight.whip * Math.sin(Math.min(one.flight.since / one.flight.long, 1) * Math.PI);
              sprung(one, 'pitch', 'pitching', Math.min(Math.max(Math.atan2(one.rising, going) * NOSE_FOLLOWS, -NOSE_DOWN), STEEPEST), TURNS.flight, step);
              sprung(one, 'roll', 'rolling', thrown * WHIP.roll, TURNS.air, step);
              sprung(one, 'yaw', 'yawing', one.flight.yaw + thrown * WHIP.yaw, TURNS.air, step);
            } else {
              if (beat) one.pitching += WHEELIE * Math.min(Math.max(o.signals.beat?.value ?? 0.8, 0.3), 1);
              sprung(one, 'pitch', 'pitching', within(slope, STEEPEST), TURNS.ground, step);
              sprung(one, 'roll', 'rolling', within(within(camber * TILTS, TILTED) - sideways * BANKS, TILTED), TURNS.ground, step);
              sprung(one, 'yaw', 'yawing', within(Math.atan2(sideways, going) * STEERS, STEERED), TURNS.ground, step);
            }
            // Its springs, and its wheels.
            const rest = one.aloft ? -HANGS : 0;
            one.sinking += (-(one.sunk - rest) * SPRING - one.sinking * DAMPING) * step;
            one.sunk = Math.min(Math.max(one.sunk + one.sinking * step, -TRAVEL), TRAVEL);
            one.turned += (speed * step) / (WHEEL * SIZE);
          }

          // Drawn: the wheels on the line it stands on, lifted as far as keeps the lower
          // of them out of the ground where the bike is tipped, and the bike on its
          // springs over them.
          const tipped = Math.sin(one.pitch) * reach;
          const high = one.high + Math.max(fore - (one.high + tipped), hind - (one.high - tipped), 0);
          const size = SIZE * one.shown * one.shown * (3 - 2 * one.shown);
          steer.setFromAxisAngle(UPRIGHT, one.yaw);
          lean.setFromAxisAngle(across, -one.pitch);
          tilt.setFromAxisAngle(ahead, one.roll);
          about.copy(turn).multiply(steer).multiply(lean).multiply(tilt);
          at.set(0, -one.sunk * SIZE, 0).applyQuaternion(about);
          bikes.put(i, { x: x + at.x, y: high + at.y, z: z + at.z }, about, size);
          spin.setFromAxisAngle(across, one.turned).premultiply(about);
          [1, -1].forEach((end, n) => {
            axle.set(0, WHEEL * SIZE, (end * BASE * SIZE) / 2).applyQuaternion(about);
            wheels.put(i * 2 + n, { x: x + axle.x, y: high + axle.y, z: z + axle.z }, spin, size);
            Object.assign(one.shades[n], { x: x + axle.x, y: high + axle.y + SHADE * SIZE, z: z + axle.z, radius: SHADE * SIZE * one.shown });
          });

          // The dirt its rear wheel throws up, from where that wheel meets the ground.
          one.since += step;
          let thrown = landed ? CLOD.landing : 0;
          if (!one.aloft && one.since >= CLOD.every) thrown = Math.max(thrown, 1);
          for (; thrown > 0 && step > 0; thrown--) {
            const clod = one.clods[one.next];
            one.next = (one.next + 1) % CLODS;
            one.since = 0;
            Object.assign(clod, {
              x, y: hind, z: z - heading * reach,
              vx: (Math.random() * 2 - 1) * CLOD.out, vy: between(CLOD.up), vz: -heading * speed * between(CLOD.back), age: 0,
            });
          }
          one.clods.forEach((clod, n) => {
            clod.age += step;
            if (clod.age >= CLOD.lasts) {
              clods.put(i * CLODS + n, nowhere, still, 0);
              return;
            }
            clod.vy -= GRAVITY * step;
            clod.x += clod.vx * step;
            clod.y += clod.vy * step;
            clod.z += clod.vz * step;
            clods.put(i * CLODS + n, clod, still, CLOD.size * one.shown * (1 - clod.age / CLOD.lasts));
          });
        });
        bikes.show(last);
        wheels.show(last * 2);
        clods.show(last * CLODS);
      },
      dispose() {
        for (const one of riding) for (const shade of one.shades) o.world.unshadow(shade);
        bikes.dispose();
        wheels.dispose();
        clods.dispose();
      },
    };
  },
};
