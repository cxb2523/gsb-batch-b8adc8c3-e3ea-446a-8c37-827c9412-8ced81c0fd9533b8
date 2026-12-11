// Rubber ducks, afloat on the scene's liquid and on the ridge alike. They drift slowly
// towards the loudest band, each to a berth of its own a little way back from the live
// row, turn to face the way they go, right themselves, and tumble when the ridge throws
// them. Yellow with an orange bill in any palette; the first is the big one. Without a
// solid surface to float on, a shape has none.
import { BufferAttribute, BufferGeometry, ConeGeometry, Quaternion, SphereGeometry, Vector3 } from 'three/webgpu';
import { attribute } from 'three/tsl';
import { LOST_BELOW, copies, heightAt, loudest, shiny } from '../lib/object-kit.js';

const YELLOW = [1, 0.6, 0.02];
const ORANGE = [1, 0.2, 0.01];
const BLACK = [0.02, 0.02, 0.03];
// The big duck's size, and the range of the others'; each floats on a ball of this share of
// its size, as heavy as this share of a ball of water.
const BIG = 0.85;
const SMALL = 0.42;
const SMALL_SPREAD = 0.2;
const BALL = 0.85;
const DENSITY = 0.4;
const BOUNCE = 0.3;
// The current: how hard it draws a duck across to the loudest band and back to its berth,
// how far either side of the band a duck's own place may be on a ridge of the usual width
// (further on a wider one, by as much), and how far back from the live row its berth may
// be, as a share of the ridge's depth.
const ACROSS = 0.4;
const ALONG = 1.3;
const HOME = 3.5;
const BERTH_FROM = 0.08;
const BERTH_SPREAD = 0.3;
// A duck drifting faster than this turns to face the way it goes, this quickly; slower, it
// turns round slowly by itself, at up to this rate either way, in radians a second.
const HEADING = 0.7;
const TURN = 2.5;
const IDLE_TURN = 0.4;
// How quickly a duck rights itself, how far it leans with the surface under it, and how
// quickly its tumbling dies away once it is afloat again.
const RIGHTING = 9;
const LEAN = 0.7;
const SPIN_DAMP = 6;
// Thrown upwards faster than this, a duck tumbles, as fast as this share of its speed.
const THROWN = 5;
const TUMBLE = 0.45;
// A lost duck comes back after this long, dropped from this high over its berth, and up to
// this much higher; the first ducks come in one after another, this far apart.
const BACK_AFTER = 1;
const DROP_HEIGHT = 3;
const DROP_SPREAD = 4;
const FIRST = 0.3;
const APART = 0.35;

// One part of the duck: a geometry squashed, turned and moved into place, in one colour.
function part(geometry, colour, { at = [0, 0, 0], scale = [1, 1, 1], tip = 0 } = {}) {
  geometry.scale(...scale);
  geometry.rotateX(tip);
  geometry.translate(...at);
  const colours = new Float32Array(geometry.attributes.position.count * 3);
  for (let i = 0; i < colours.length; i++) colours[i] = colour[i % 3];
  geometry.setAttribute('color', new BufferAttribute(colours, 3));
  return geometry;
}

// The parts as one geometry.
function joined(parts) {
  const count = parts.reduce((n, g) => n + g.attributes.position.count, 0);
  const position = new Float32Array(count * 3);
  const normal = new Float32Array(count * 3);
  const colour = new Float32Array(count * 3);
  const index = [];
  let from = 0;
  for (const g of parts) {
    position.set(g.attributes.position.array, from * 3);
    normal.set(g.attributes.normal.array, from * 3);
    colour.set(g.attributes.color.array, from * 3);
    for (const i of g.index.array) index.push(i + from);
    from += g.attributes.position.count;
    g.dispose();
  }
  const whole = new BufferGeometry();
  whole.setAttribute('position', new BufferAttribute(position, 3));
  whole.setAttribute('normal', new BufferAttribute(normal, 3));
  whole.setAttribute('color', new BufferAttribute(colour, 3));
  whole.setIndex(index);
  return whole;
}

// A rubber duck about two and a half units long, facing +z, its waterline near y = 0.
const duckGeometry = () => joined([
  part(new SphereGeometry(1, 28, 18), YELLOW, { scale: [0.95, 0.72, 1.25] }),
  part(new ConeGeometry(0.42, 0.9, 16), YELLOW, { tip: -1.05, at: [0, 0.32, -1.05] }),
  part(new SphereGeometry(0.62, 24, 16), YELLOW, { at: [0, 0.98, 0.6] }),
  part(new SphereGeometry(1, 16, 10), ORANGE, { scale: [0.34, 0.12, 0.36], at: [0, 0.9, 1.2] }),
  part(new SphereGeometry(0.085, 10, 8), BLACK, { at: [0.27, 1.16, 1.07] }),
  part(new SphereGeometry(0.085, 10, 8), BLACK, { at: [-0.27, 1.16, 1.07] }),
  part(new SphereGeometry(1, 16, 10), YELLOW, { scale: [0.2, 0.42, 0.72], at: [0.9, 0.1, -0.1] }),
  part(new SphereGeometry(1, 16, 10), YELLOW, { scale: [0.2, 0.42, 0.72], at: [-0.9, 0.1, -0.1] }),
]);

const MOST = 8;

export default {
  name: 'ducks',
  most: MOST,
  needs: 'surface',
  build: (o) => {
    const { world, surface } = o;
    const most = MOST;
    const UP = new Vector3(0, 1, 0);
    const drawn = copies(o, duckGeometry(), shiny(o, { colour: attribute('color', 'vec3') }), most);
    const band = loudest(o);
    let count = 0;
    const ducks = Array.from({ length: most }, (_, i) => {
      const size = i === 0 ? BIG : SMALL + Math.random() * SMALL_SPREAD;
      const radius = size * BALL;
      const body = world.add({ radius, mass: radius ** 3 * DENSITY, bounce: BOUNCE, buoyant: true });
      body.live = false;
      return {
        body, size, wait: FIRST + i * APART, out: true, afloat: false,
        home: (Math.random() - 0.5) * 2, berth: BERTH_FROM + Math.random() * BERTH_SPREAD,
        yaw: Math.random() * Math.PI * 2, turn: (Math.random() - 0.5) * 2 * IDLE_TURN,
        q: new Quaternion(), spin: new Vector3(),
      };
    });

    // Where along the ridge a duck's berth is: measured from the live row, which flowing
    // away is behind the calm in front of the ridge and flowing towards is the far end.
    const berthZ = (duck) => {
      const { near, far } = surface.reach();
      const away = o.ridge.u.flow.value < 0.5;
      const live = away ? near - (o.apron ?? 0) * o.ridge.u.spacing.value : far;
      const end = away ? far : near;
      return live + (end - live) * duck.berth;
    };

    // A duck's own place across the ridge, beside the loudest band at `x`.
    const placeX = (duck, x) => x + duck.home * HOME * o.ridge.wide.value;

    function drop(duck, x) {
      const { body } = duck;
      body.x = placeX(duck, x);
      body.z = berthZ(duck);
      body.y = heightAt(o, body.x, body.z) + DROP_HEIGHT + Math.random() * DROP_SPREAD;
      body.vx = 0;
      body.vy = -2;
      body.vz = 0;
      body.sunk = false;
      duck.q.setFromAxisAngle(UP, duck.yaw);
      duck.spin.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(4);
      duck.out = false;
      duck.afloat = false;
    }

    const turned = new Quaternion();
    const upright = new Quaternion();
    const axis = new Vector3();
    function frame(tick) {
      const { dt } = tick;
      if (!(dt > 0)) return;
      const x = band(dt);
      const ground = o.rules?.ground ?? 0;
      for (let i = 0; i < most; i++) {
        const duck = ducks[i];
        const { body } = duck;
        if (!body.live) continue;
        if (duck.out) {
          duck.wait -= dt;
          if (duck.wait <= 0) drop(duck, x);
          continue;
        }
        if (body.sunk || body.y < ground - LOST_BELOW) {
          duck.out = true;
          duck.wait = BACK_AFTER;
          body.sunk = true;
          continue;
        }
        const was = duck.afloat;
        duck.afloat = body.afloat;
        if (body.afloat) {
          // The current draws it to its own place beside the loudest band, and to its berth.
          body.vx += (placeX(duck, x) - body.x) * ACROSS * dt;
          body.vz += (berthZ(duck) - body.z) * ALONG * dt;
          // It rights itself, leans with the surface and turns to face the way it drifts.
          if (Math.hypot(body.vx, body.vz) > HEADING) {
            let to = Math.atan2(body.vx, body.vz) - duck.yaw;
            to = Math.atan2(Math.sin(to), Math.cos(to));
            duck.yaw += to * Math.min(TURN * dt, 1);
          } else duck.yaw += duck.turn * dt;
          const under = surface.touch([body.x, body.y, body.z], body.radius * 2);
          const n = under?.normal ?? [0, 1, 0];
          axis.set(n[0] * LEAN, 1, n[2] * LEAN).normalize();
          upright.setFromUnitVectors(UP, axis).multiply(turned.setFromAxisAngle(UP, duck.yaw));
          duck.q.slerp(upright, 1 - Math.exp(-RIGHTING * dt));
          duck.spin.multiplyScalar(Math.exp(-SPIN_DAMP * dt));
        } else {
          // Thrown: it tumbles until it lands.
          if (was && body.vy > THROWN) {
            const way = Math.random() * Math.PI * 2;
            duck.spin.set(Math.cos(way), 0, Math.sin(way)).multiplyScalar(body.vy * TUMBLE);
          }
          const rate = duck.spin.length();
          if (rate * dt > 1e-5) duck.q.premultiply(turned.setFromAxisAngle(axis.copy(duck.spin).divideScalar(rate), rate * dt));
        }
      }
      for (let i = 0; i < count; i++) {
        const duck = ducks[i];
        drawn.put(i, duck.body, duck.q, duck.out ? 0 : duck.size);
      }
    }

    return {
      object: drawn.mesh,
      // Shows the first `n` ducks; the bodies of the rest leave the world until shown again,
      // when they come back as if lost.
      setCount(n) {
        count = Math.min(Math.max(Math.round(n), 0), most);
        ducks.forEach((duck, i) => {
          const live = i < count;
          if (live && !duck.body.live) {
            duck.out = true;
            duck.wait = FIRST + i * APART;
            duck.body.sunk = true;
          }
          duck.body.live = live;
        });
        drawn.show(count);
      },
      frame,
      dispose() {
        for (const duck of ducks) world.remove(duck.body);
        drawn.dispose();
      },
    };
  },
};
