// A plasma discharge over the ridge: an electrode glowing in the sky, and filaments of light
// wandering down from it to the far end of the ridge, one for each slice of the spectrum,
// thick and bright where its slice is loud and a faint thread where it is quiet. On a strong
// beat they swing together to the loudest band and drift apart again. After the plasma
// globe of Adam Chernick's Codevember 2026 "Bolt" (MIT): a core hotter than white in a
// sheath of glowing gas, fraying into twigs towards its foot.
import { Matrix4, Vector2, Vector4 } from 'three/webgpu';
import { atan, clamp, exp, float, length, mix, screenUV, sin, smoothstep, uniform, vec2, vec3 } from 'three/tsl';
import { centred, createView, dither, follow } from '../lib/backdrop-kit.js';

const FILAMENTS = 14;
// How high over the horizon the electrode hangs, and its radius, in screen heights.
const HANG = 0.25;
const BALL = 0.013;
// How far a filament strays from the straight way down, in radians about the electrode.
const STRAY = 0.2;
// A beat gathers the filaments at most this often, in seconds, and they take about this
// long to let go again.
const GATHER_GAP = 0.9;
const GATHER_HOLD = 0.45;
// As the ridge places its rows: how far in front of the origin rows coming towards the
// camera run.
const LEAD = 6.4;
// How far along the ridge's depth the feet come down: short of the far end, so the ridge
// itself hides them.
const REACH = 0.85;

export default {
  name: 'plasma',
  build: ({ uv, background, stops, light, resolution, pixelRatio, time, still }) => {
    const view = createView();
    const electrode = uniform(new Vector2(0, 0.3));
    // Each filament as the frame leaves it: the angle its foot lies at from the electrode
    // (0 straight down), how far off, and how loud its slice is.
    const filaments = Array.from({ length: FILAMENTS }, () => uniform(new Vector4(0, 0.4, 0, 0)));
    const loud = uniform(0);
    const feet = Array.from({ length: FILAMENTS }, () => new Vector2());
    const levels = new Float32Array(FILAMENTS);
    const toClip = new Matrix4();
    const at = new Vector4();
    let since = GATHER_GAP;
    let pull = 0;
    let placed = false;

    const [low, , high] = stops;
    const gas = mix(low, high, 0.4);
    // The sky with nothing in it but the glow the discharge throws on the air round the
    // electrode: what the ridge hides the filaments with.
    const air = (p) => {
      const r = length(p.sub(electrode));
      const wash = exp(r.mul(-4.5)).mul(loud.mul(0.22).add(0.07)).add(exp(r.mul(-1.4)).mul(0.03));
      return mix(background.add(gas.mul(wash)), mix(background, gas, wash.mul(0.5)), light);
    };

    const p = centred(uv, resolution);
    const q = p.sub(electrode);
    const r = length(q);
    const angle = atan(q.x, q.y.negate());
    const clock = time.mul(mix(1, 0.2, still));
    let glow = vec3(0);
    let ink = float(0);
    filaments.forEach((filament, i) => {
      // Numbers of the filament's own, so no two wander alike.
      const own = i * 2.399 + 0.7;
      const pace = 0.75 + ((i * 7) % 5) * 0.11;
      const level = filament.z;
      const s = r.div(filament.y);
      // Its path: the straight way to its foot, bent by slow swells and a quicker shiver,
      // free where it leaves the electrode and pinned where it lands.
      const pinned = smoothstep(1, 0.7, s);
      const wander = sin(s.mul(4.2).add(clock.mul(0.7 * pace)).add(own)).mul(0.55)
        .add(sin(s.mul(9.7).sub(clock.mul(1.3 * pace)).add(own * 2.3)).mul(0.3))
        .add(sin(s.mul(21).add(clock.mul(2.9)).add(own * 5.1)).mul(0.11));
      const path = filament.x.add(wander.mul(pinned).mul(STRAY));
      const across = angle.sub(path).mul(r).mul(resolution.y);
      const on = smoothstep(1, 0.97, s).mul(smoothstep(0, 0.03, s));
      const flicker = sin(clock.mul(19 * pace).add(own * 3)).mul(0.1).add(0.9);
      const bright = level.mul(1.5).add(0.2).mul(flicker).mul(on);
      const thin = mix(1, 0.6, clamp(s, 0, 1));
      const core = exp(across.div(pixelRatio.mul(level.mul(1.5).add(0.8)).mul(thin)).pow(2).negate());
      // The sheath is slight where the filaments leave the electrode together, so a crowd
      // of them does not burn out the sky round it.
      const sheath = exp(across.div(pixelRatio.mul(level.mul(13).add(5))).pow(2).negate()).mul(mix(0.3, 1, clamp(s, 0, 1)));
      // Over its last third it frays into two twigs that fork away and fizz.
      const forked = clamp(s.sub(0.64).div(0.36), 0, 1);
      const spread = forked.pow(1.4).mul(sin(clock.mul(5 * pace).add(own * 4)).mul(0.25).add(0.75)).mul(0.11);
      const fizz = sin(s.mul(70).add(clock.mul(13)).add(own)).mul(forked).mul(0.012);
      const twigWidth = pixelRatio.mul(0.75);
      const twig = (side, reach) => exp(angle.sub(path.add(spread.mul(side)).add(fizz.mul(side))).mul(r).mul(resolution.y).div(twigWidth).pow(2).negate())
        .mul(smoothstep(0, 0.2, forked)).mul(smoothstep(reach, reach - 0.1, s));
      const twigs = twig(1, 0.97).add(twig(-1.3, 0.9)).mul(0.5);
      // Gas of one colour near the electrode, another towards the foot.
      const tint = mix(low, high, smoothstep(0.45, 0.97, s));
      const hot = mix(vec3(1), tint, 0.25);
      glow = glow.add(hot.mul(core.add(twigs).mul(2.6)).add(tint.mul(sheath.mul(0.42))).mul(bright));
      ink = ink.add(core.add(twigs).add(sheath.mul(0.25)).mul(bright));
    });
    // The electrode: a white-hot ball in a halo of the gas.
    const ball = smoothstep(BALL, BALL * 0.8, r);
    const halo = exp(r.div(BALL * 2.6).pow(2).negate());
    glow = glow.add(vec3(1.6).mul(ball)).add(mix(gas, vec3(1), 0.4).mul(halo.mul(loud.mul(0.6).add(0.7))));
    ink = ink.add(ball).add(halo.mul(0.5));

    // On a light background the discharge is drawn in ink.
    const sky = air(p);
    const lit = sky.add(glow);
    const drawn = mix(sky, mix(gas, vec3(0), 0.55), clamp(ink, 0, 0.92));
    return {
      colour: mix(lit, drawn, light).add(dither()),
      veil: () => air(centred(vec2(screenUV.x, screenUV.y.oneMinus()), resolution)),
      solid: true,
      frame: ({ dt, camera, shared }) => {
        view.update(camera);
        const calm = shared.still.value > 0.5;
        const ridge = shared.ridge;
        const u = ridge.u;
        const size = resolution.value;
        const aspect = size.x / Math.max(size.y, 1);
        const horizon = Math.min(Math.max(view.horizon.value, 0.42), 0.66);
        electrode.value.set(0, Math.min(horizon - 0.5 + HANG, 0.42));

        // How loud each filament's slice of the live row is.
        const live = ridge.texture.image.data;
        const points = ridge.points;
        let sum = 0;
        for (let i = 0; i < FILAMENTS; i++) {
          const from = Math.floor((i / FILAMENTS) * points);
          const to = Math.max(Math.floor(((i + 1) / FILAMENTS) * points), from + 1);
          let most = 0;
          for (let j = from; j < to; j++) most = Math.max(most, live[j]);
          const level = Math.min(most * 1.25, 1);
          levels[i] = follow(levels[i], level, dt, level > levels[i] ? 0.04 : 0.3);
          sum += levels[i];
        }
        loud.value = sum / FILAMENTS;

        // A strong beat gathers them at the loudest band.
        since += dt;
        const s = shared.signals;
        if (!calm && s.beat.value > 0.85 && since > GATHER_GAP) {
          since = 0;
          pull = 1;
        }
        pull *= Math.exp(-dt / GATHER_HOLD);

        // Where each lands: over its own bands on the level ground the ridge stands on,
        // towards the far end, as the camera sees that point.
        const rows = u.rows.value;
        const far = u.flow.value < 0.5 ? -(rows - 1) * u.spacing.value : LEAD - (rows - 1) * u.spacing.value;
        const depth = far * REACH;
        toClip.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
        for (let i = 0; i < FILAMENTS; i++) {
          const own = (i + 0.5) / FILAMENTS;
          const along = own + (s.peakAt.value - own) * pull * (0.55 + 0.45 * ((i * 5) % 7) / 6);
          at.set((along - 0.5) * ridge.WIDTH * ridge.wide.value, 0, depth, 1).applyMatrix4(toClip);
          // A point behind the eye has no place on screen: a plain fan along the horizon.
          let x = (along - 0.5) * 1.5;
          let y = horizon - 0.5 - 0.04;
          if (at.w > 0.1) {
            x = (at.x / at.w) * 0.5 * aspect;
            y = (at.y / at.w) * 0.5;
          }
          x = Math.min(Math.max(x, -aspect * 0.5 - 0.2), aspect * 0.5 + 0.2);
          y = Math.min(y, electrode.value.y - 0.1);
          const foot = feet[i];
          if (placed) foot.set(follow(foot.x, x, dt, 0.09), follow(foot.y, y, dt, 0.09));
          else foot.set(x, y);
          const dx = foot.x - electrode.value.x;
          const dy = foot.y - electrode.value.y;
          filaments[i].value.set(Math.atan2(dx, -dy), Math.max(Math.hypot(dx, dy), 0.05), levels[i], 0);
        }
        placed = true;
      },
    };
  },
};
