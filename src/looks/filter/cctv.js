// A security monitor split four ways, four cameras watching the same scene, each its own
// kind: a colour camera, a monochrome one under its own infrared lamps, a wide fisheye dome,
// and a cheap one mounted crooked whose colour has gone pink. The first sees the scene as
// it is shown; the others are mounted elsewhere about it, each somewhere new every time the
// monitor is switched on. Each sends frames at its own rate, so the slow ones lag behind
// the music; their labels, the recorder's clock and thin borders sit over them. A beat
// counts as motion: the slow cameras snap a frame at once and mark it. A drop knocks one
// camera's signal out for a moment, and it comes back looking from somewhere else.
import { HalfFloatType, PerspectiveCamera, RenderTarget, RendererUtils, Spherical, Vector2, Vector3, Vector4 } from 'three/webgpu';
import { abs, clamp, float, floor, length, max, min, mix, rand, rotate, rtt, smoothstep, step, tan, texture, uniform, uv, vec2, vec3, vec4 } from 'three/tsl';
import { barrelUV } from 'three/addons/tsl/display/CRT.js';
import { feedback } from '../lib/filter-feedback.js';
import { createLettering } from '../lib/filter-lettering.js';
import { groundOf, handOn } from '../lib/filter-ground.js';
import { luma, onsetOf, shoulder, toDisplay, toLinear } from '../lib/filter-kit.js';

// The cameras' memory is kept at this share of the canvas's size, so a quarter holds about
// what a security camera sends.
const SCALE = 0.5;
// Seconds between frames for each camera, and the share by which a frame may come early or
// late. With less motion asked for, no camera is slower than STILL_INTERVAL.
const INTERVALS = [1 / 25, 1 / 8, 1 / 4, 1 / 2];
const JITTER = 0.15;
const STILL_INTERVAL = 0.25;
// A beat is motion: a camera slower than MOTION_GAP seconds a frame takes one at once (if it
// has not just taken one), and its label is marked for MARK_SECONDS.
const MOTION_GAP = 0.2;
const MARK_SECONDS = 0.6;
// CAM 01's lens bulges this much; CAM 02 sees a little closer in, by ZOOM_02.
const BARREL = 0.06;
const ZOOM_02 = 1.1;
// CAM 03, the dome: a circular fisheye, its circle this share of the quarter's shorter side
// across, looking this far off its axis (radians) at the circle's rim.
const DOME = 0.96;
const DOME_ANGLE = 1.25;
// Where the dome looks past the picture's edge it sees the palette's background, faded in
// over this share of the picture.
const DOME_EDGE = 0.04;
// CAM 04: turned on its mount by this many radians and seen this much closer, to hide its
// corners. A cheap camera with a soft lens.
const CROOKED = 0.07;
const ZOOM_04 = 1.22;
// Which cameras read a half-size copy of the picture: the dome, which crowds the whole
// picture into its circle, and CAM 04, whose lens is soft.
const SOFT = [false, false, true, true];
// Where the cameras after the first are mounted, each against where the first is: turned
// about the point it looks at by between `turn[0]` and `turn[1]` degrees, to the side
// `side` says (1 or -1, as the first of them falls; 0 for either); raised or lowered by
// `tilt` degrees, or with `above` set at that many degrees from straight overhead; at
// `away` times its distance; and looking up to `pan` of that distance off its point.
// None looks from lower than LOWEST degrees above level or nearer overhead than HIGHEST.
const MOUNTS = [
  { turn: [28, 55], side: 1, tilt: [-16, -4], away: [0.72, 0.95], pan: 0.06 },
  { turn: [0, 50], side: 0, above: [12, 30], away: [0.8, 1.05], pan: 0.05 },
  { turn: [35, 75], side: -1, tilt: [-10, 18], away: [0.9, 1.3], pan: 0.1 },
];
const LOWEST = 4;
const HIGHEST = 8;
// Their views are drawn at this share of the canvas's size each way.
const VIEW_SCALE = 0.5;
// How far the cameras lean from the average of what each of their pixels covers towards
// its strongest, so thin lines keep their strength as the picture shrinks; further on a
// light palette, whose dark lines count for little in linear light.
const LEAN = 0.35;
const LEAN_LIGHT = 0.8;
// Each camera's colour, in display values: how much colour it keeps, the tint its white
// balance gives it (CAM 01 cool, CAM 03 warm, CAM 04 pink, its infrared filter stuck), how
// far its blacks are lifted, and its grain. CAM 02 is monochrome and keeps no colour.
const SATURATION = [0.85, 0, 0.7, 0.55];
const TINT = [[0.9, 0.95, 1], [0.97, 1, 1.02], [1.07, 0.98, 0.84], [1.08, 0.84, 1.02]];
const LIFT = [[0.03, 0.03, 0.03], [0, 0, 0], [0.02, 0.02, 0.02], [0.06, 0.02, 0.06]];
const GRAIN = [0.025, 0.07, 0.035, 0.045];
// CAM 02 turns brightness up by IR_GAIN and lifts its blacks by IR_LIFT, easing highlights
// from IR_KNEE so they do not burn out; its infrared lamps light the middle of its view,
// brighter by HOTSPOT there, with a glow of GLOW off whatever is in front of them. A light
// scene needs less of both, by LIGHT_EASE.
const IR_GAIN = 1.3;
const IR_LIFT = 0.03;
const IR_KNEE = 0.68;
const HOTSPOT = 0.35;
const GLOW = 0.07;
const LIGHT_EASE = 0.7;
// The borders between the quarters, in CSS pixels, and their grey (display value).
const BORDER = 2;
const BORDER_GREY = 0.62;
// A lost signal: a burst of snow for SNOW_SECONDS, the recorder's blue for LOST_SECONDS
// with its notice, and snow again as the picture comes back. None is lost in the filter's
// first SETTLE seconds: a drop on the first beat after a silence is usually those.
const SNOW_SECONDS = 0.22;
const LOST_SECONDS = 1.5;
const SETTLE = 6;
const LOST_BLUE = [0.04, 0.09, 0.42];
// The snow's specks, in CSS pixels, and how many times a second it changes.
const SPECK = 1.5;
const SNOW_RATE = 50;
// The lettering's room from the quarters' edges, as shares of the screen, and the red of
// the recorder's recording and motion marks. The clock takes the longest of its forms that
// fits within CLOCK_ROOM of its quarter's width.
const MARGIN = [0.014, 0.022];
const RED = '#ff3b30';
const CLOCK_ROOM = 0.9;

const DAYS = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];
const two = (n) => String(n).padStart(2, '0');
// The recorder's clock, longest first: `● REC  28-11-2026 SAT 17:05:32`, then without the
// day, with a short year, and the time alone.
const clocksOf = (d) => {
  const date = `${two(d.getDate())}-${two(d.getMonth() + 1)}-${d.getFullYear()}`;
  const time = `${two(d.getHours())}:${two(d.getMinutes())}:${two(d.getSeconds())}`;
  return [
    [['● ', RED], [`REC  ${date} ${DAYS[d.getDay()]} ${time}`]],
    [['● ', RED], [`REC ${date} ${time}`]],
    [['● ', RED], [`${date.slice(0, 6)}${date.slice(8)} ${time}`]],
    [['● ', RED], [time]],
  ];
};
const rad = (degrees) => (degrees * Math.PI) / 180;
const between = ([least, most]) => least + Math.random() * (most - least);
const ease = (from, to, x) => {
  const t = Math.min(Math.max((x - from) / (to - from), 0), 1);
  return t * t * (3 - 2 * t);
};

export default {
  name: 'cctv',
  build: (context) => {
    const { colour, uv: screen, resolution, pixelRatio, light, background, renderer, scene, sceneCamera, sceneTarget, sceneLead } = context;
    const ground = groundOf(context);
    // Only the first filter is shown the scene itself, which can be drawn again from
    // somewhere else; one that follows another is shown that filter's picture, and all four
    // cameras see it from where the first does.
    const mounted = !colour.isRTTNode && !!(renderer && scene && sceneCamera && sceneTarget);
    // The view of whichever camera mounted elsewhere is taking a frame. It is drawn without
    // antialiasing: every pixel a camera keeps is taken from several of the view's.
    const view = mounted ? new RenderTarget(1, 1, { type: HalfFloatType }) : null;
    const viewed = view ? texture(view.texture) : null;
    const [mx, my] = MARGIN;
    const label = (x, y) => ({ columns: 9, rows: 1, at: [x + mx, y + my], align: [0, 0] });
    const lossAt = uniform(new Vector2(0.25, 0.25));
    const osd = createLettering(context, {
      cam0: label(0, 0),
      cam1: label(0.5, 0),
      cam2: label(0, 0.5),
      cam3: label(0.5, 0.5),
      clock: { columns: 30, rows: 1, at: [1 - mx, 1 - my], align: [1, 1], justify: 'right' },
      loss: { columns: 10, rows: 1, at: lossAt, align: [0.5, 0.5], justify: 'centre' },
    }, { cap: 0.022 });

    // Set each frame: which cameras take a frame now (1 each), each camera's grain seed (a
    // small number, under 64, thrown afresh with each of its frames, so the grain keeps its
    // fineness however long the page runs), the snow's seed, and the lost signal: which
    // quarter, how much of its blue and its snow.
    const ticks = uniform(new Vector4());
    const seeds = uniform(new Vector4());
    const flake = uniform(new Vector2());
    const lostTile = uniform(-1);
    const lost = uniform(0);
    const snow = uniform(0);

    const aspect = resolution.x.div(resolution.y);
    const square = vec2(aspect, 1);
    const pick = (k, values) => values.reduce((chosen, value, i) => (i === 0 ? value : abs(k.sub(i)).lessThan(0.5).select(value, chosen)));
    const quarterOf = (at) => clamp(floor(at.mul(2)), vec2(0), vec2(1));

    // Where in the picture each camera looks from point `l` of its own quarter (0 to 1 from
    // the quarter's top left), and whether it sees anything there.
    const lensOf = (k, l) => {
      const plain = barrelUV(float(BARREL), l);
      const closer = l.sub(0.5).div(ZOOM_02).add(0.5);
      // The dome: the picture redrawn as an equidistant fisheye inside a circle, its rim
      // seeing the picture's corners.
      const q = l.sub(0.5).mul(square);
      const r = length(q).max(1e-5);
      const rim = min(aspect, 1).mul(DOME / 2);
      const reach = tan(min(r.div(rim).mul(DOME_ANGLE), 1.5)).div(Math.tan(DOME_ANGLE)).mul(length(square).mul(0.5));
      const dome = q.mul(reach.div(r)).div(square).add(0.5);
      const inDome = float(1).sub(smoothstep(rim.sub(0.004), rim, r));
      const room = min(min(dome.x, float(1).sub(dome.x)), min(dome.y, float(1).sub(dome.y)));
      const onPicture = smoothstep(0, DOME_EDGE, room);
      const crooked = rotate(l.sub(0.5).mul(square), CROOKED).div(square).div(ZOOM_04).add(0.5);
      return {
        at: pick(k, [plain, closer, dome, crooked]),
        seen: pick(k, [float(1), float(1), inDome, float(1)]),
        onPicture: pick(k, [float(1), float(1), onPicture, float(1)]),
      };
    };

    // Each camera's colour, from the picture's linear colour, as linear colour.
    const developed = (k, rgb, l, grain) => {
      const d = clamp(toDisplay(rgb), 0, 1);
      const y = luma(d);
      const tinted = (i, c) => c.mul(vec3(...TINT[i])).add(vec3(...LIFT[i]));
      const coloured = (i) => tinted(i, mix(vec3(y), d, SATURATION[i]));
      // CAM 02: infrared, grey and hard, its lamps brightest in the middle.
      const lit = float(1).sub(smoothstep(0, 0.8, length(l.sub(0.5).mul(square)))).mul(float(1).sub(light.mul(LIGHT_EASE)));
      const boosted = y.mul(float(IR_GAIN).sub(light.mul(LIGHT_EASE * (IR_GAIN - 1)))).add(IR_LIFT).mul(lit.mul(HOTSPOT).add(1)).add(lit.mul(lit).mul(GLOW));
      const infrared = tinted(1, shoulder(vec3(boosted), IR_KNEE).min(1));
      const amount = pick(k, GRAIN.map((g) => float(g)));
      return toLinear(clamp(pick(k, [coloured(0), infrared, coloured(2), coloured(3)]).add(grain.mul(amount)), 0, 1));
    };

    // Four taps round a point, `apart` pixels of the picture away diagonally, leant from
    // their average towards their strongest (their darkest, on a light palette).
    const pixel = vec2(1).div(resolution);
    const lean = (read, at, apart) => {
      const taps = [[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([x, y]) => read(clamp(at.add(pixel.mul(vec2(x, y)).mul(apart)), 0, 1)));
      const mean = taps.reduce((a, b) => a.add(b)).mul(0.25);
      const most = taps.reduce((a, b) => max(a, b));
      const least = taps.reduce((a, b) => min(a, b));
      return mean.add(mix(most.sub(mean).mul(LEAN), least.sub(mean).mul(LEAN_LIGHT), light));
    };
    // The half-size copy: each of its pixels the four under it. The cameras mounted
    // elsewhere have views of their own at that size, and no need of it.
    const halved = mounted ? null : rtt(vec4(lean((p) => colour.sample(p).rgb, uv(), 0.5), 1), null, null, { type: HalfFloatType, resolutionScale: 0.5, depthBuffer: false });

    // Camera `k` seeing a picture read by `read(point)` (or, for the soft cameras, by
    // `readSoft(point)`) from point `l` of its quarter. Each of the memory's pixels stands for
    // about four of the picture's across, which the taps cover; the soft cameras' taps on the
    // half-size copy cover eight. With `readOwn`, every camera after the first reads that
    // instead: its own view, at half size.
    const shoot = (k, l, read, readSoft, grain, readOwn = null) => {
      const { at, seen, onPicture } = lensOf(k, l);
      const sharp = lean(read, at, 1);
      const picked = readOwn
        ? k.lessThan(0.5).select(sharp, lean(readOwn, at, pick(k, SOFT.map((isSoft) => float(isSoft ? 2 : 1)))))
        : pick(k, SOFT.map((isSoft) => (isSoft ? lean(readSoft, at, 2) : sharp)));
      const kept = mix(background, picked, onPicture);
      return developed(k, kept, l, grain).mul(seen);
    };

    // The cameras' frames, each quarter redrawn only when its camera takes a frame.
    const memory = feedback(({ previous, uv: at, fresh }) => {
      const quarter = quarterOf(at);
      const k = quarter.x.add(quarter.y.mul(2));
      const l = at.mul(2).sub(quarter);
      const seed = pick(k, [seeds.x, seeds.y, seeds.z, seeds.w]);
      const grain = rand(floor(at.mul(resolution).mul(SCALE)).add(vec2(seed, seed.mul(0.37).add(k.mul(17.1))))).sub(0.5);
      const ticked = pick(k, [ticks.x, ticks.y, ticks.z, ticks.w]);
      const main = (p) => colour.sample(p).rgb;
      if (!mounted) {
        return max(ticked, fresh).greaterThan(0.5).select(vec4(shoot(k, l, main, (p) => halved.sample(p).rgb, grain), 1), previous.sample(at));
      }
      // A camera mounted elsewhere has a view only as it takes a frame: with nothing
      // remembered and no frame taken, its quarter is dark until its next one.
      const first = k.lessThan(0.5);
      const take = first.select(max(ticked, fresh), ticked);
      const held = fresh.greaterThan(0.5).select(vec4(0, 0, 0, 1), previous.sample(at));
      return take.greaterThan(0.5).select(vec4(shoot(k, l, main, null, grain, (p) => viewed.sample(p).rgb), 1), held);
    }, { scale: SCALE });
    const frames = memory.getTextureNode();

    // The monitor at screen point `at`: a quarter's frame (or, with `live`, what its camera
    // would see of a picture read by `live(point)`), its lost signal, and the borders.
    const half = vec2(0.5).div(resolution.mul(SCALE));
    const monitor = (at, live = null) => {
      const quarter = quarterOf(at);
      const k = quarter.x.add(quarter.y.mul(2));
      let c = live
        ? shoot(k, at.mul(2).sub(quarter), live, live, float(0))
        : frames.sample(clamp(at, quarter.mul(0.5).add(half), quarter.mul(0.5).add(0.5).sub(half))).rgb;
      // The lost camera's quarter: the recorder's blue, and snow as the signal goes and comes.
      const here = step(abs(k.sub(lostTile)), 0.5);
      const px = at.mul(resolution);
      const fuzz = rand(floor(px.div(pixelRatio.mul(SPECK))).add(flake));
      c = mix(c, toLinear(vec3(...LOST_BLUE)), here.mul(lost));
      // Mostly dark, with bright specks.
      c = mix(c, vec3(fuzz.mul(fuzz).mul(0.8)), here.mul(snow));
      // Thin grey borders between the quarters.
      const line = pixelRatio.mul(BORDER / 2);
      const middle = resolution.mul(0.5);
      const onBorder = max(step(abs(px.x.sub(middle.x)), line), step(abs(px.y.sub(middle.y)), line));
      return mix(c, toLinear(vec3(BORDER_GREY)), onBorder);
    };

    // The lettering, on top of everything.
    const ink = osd.at(screen);
    const picture = mix(monitor(screen), toLinear(ink.rgb), ink.a);
    const output = handOn(vec4(picture, 1), (at) => monitor(at, ground));

    // Where each camera after the first is mounted, against the first: thrown afresh by
    // `mount`. The second and the fourth are put on opposite sides.
    const handed = Math.random() < 0.5 ? 1 : -1;
    const mounts = MOUNTS.map(() => null);
    const mount = (i) => {
      const m = MOUNTS[i];
      const side = (m.side || (Math.random() < 0.5 ? 1 : -1)) * (m.side ? handed : 1);
      mounts[i] = {
        turn: rad(side * between(m.turn)),
        tilt: m.tilt ? rad(between(m.tilt)) : 0,
        above: m.above ? rad(between(m.above)) : null,
        away: between(m.away),
        pan: [0, 1, 2].map(() => (Math.random() * 2 - 1) * m.pan),
      };
    };
    MOUNTS.forEach((m, i) => mount(i));
    const eye = new PerspectiveCamera();
    const orbit = new Spherical();
    const offset = new Vector3();
    const centre = new Vector3();
    const aim = new Vector3();
    let saved;
    // Draws the scene as camera `i` (1 to 3) sees it now, into the view.
    function draw(i) {
      const m = mounts[i - 1];
      // The first camera's place about the point it looks at, and how far its clip planes
      // reach either side of that point; a ridge that carries the camera carries them all.
      offset.copy(sceneCamera.position).sub(sceneTarget);
      const reach = Math.max(sceneCamera.far - offset.length(), 1);
      orbit.setFromVector3(offset);
      orbit.theta += m.turn;
      orbit.phi = Math.min(Math.max(m.above ?? orbit.phi - m.tilt, rad(HIGHEST)), rad(90 - LOWEST));
      orbit.radius *= m.away;
      centre.copy(sceneTarget);
      if (sceneLead) centre.add(sceneLead);
      eye.position.setFromSpherical(orbit).add(centre);
      aim.fromArray(m.pan).multiplyScalar(orbit.radius).add(centre);
      eye.lookAt(aim);
      eye.fov = sceneCamera.fov;
      eye.aspect = sceneCamera.aspect;
      eye.near = Math.max(0.5, orbit.radius - reach);
      eye.far = orbit.radius + reach;
      eye.updateProjectionMatrix();
      eye.updateMatrixWorld();
      const w = Math.max(1, Math.round(resolution.value.x * VIEW_SCALE));
      const h = Math.max(1, Math.round(resolution.value.y * VIEW_SCALE));
      if (view.width !== w || view.height !== h) view.setSize(w, h);
      saved = RendererUtils.resetRendererState(renderer, saved);
      renderer.setRenderTarget(view);
      renderer.render(scene, eye);
      RendererUtils.restoreRendererState(renderer, saved);
    }

    // Each camera's clock: seconds until its next frame; whether it owes one, and whether
    // a beat hurried it.
    const due = INTERVALS.map(() => 0);
    const owed = INTERVALS.map(() => false);
    const hurried = INTERVALS.map(() => false);
    let turn = 0;
    let sized = '';
    let moved = false;
    const marked = INTERVALS.map(() => 0);
    const thrown = [0, 0, 0, 0];
    const beat = onsetOf('beat');
    const dropped = onsetOf('drop');
    let losing = -1;
    let lostCamera = -1;
    let age = 0;
    let flakeNo = -1;
    let shown = '';

    function frame({ dt, seconds, shared }) {
      const s = shared.signals;
      const still = (shared.still?.value ?? 0) > 0.5;
      const motion = beat(s) && !still;
      const tick = [0, 0, 0, 0];
      INTERVALS.forEach((interval, i) => {
        const every = still ? Math.min(interval, STILL_INTERVAL) : interval;
        due[i] -= dt;
        marked[i] = Math.max(0, marked[i] - dt);
        if (motion && interval > MOTION_GAP && due[i] < every - MOTION_GAP) hurried[i] = true;
        if (due[i] <= 0 || hurried[i]) owed[i] = true;
      });
      // After a change of size nothing is remembered, and every camera owes a frame.
      const size = `${resolution.value.x}x${resolution.value.y}`;
      if (size !== sized) {
        sized = size;
        owed.fill(true);
      }
      const take = (i) => {
        const every = still ? Math.min(INTERVALS[i], STILL_INTERVAL) : INTERVALS[i];
        tick[i] = 1;
        thrown[i] = Math.random() * 64;
        due[i] = Math.max(due[i], 0) + every * (1 + (Math.random() * 2 - 1) * JITTER);
        if (hurried[i]) {
          due[i] = every;
          marked[i] = MARK_SECONDS;
        }
        owed[i] = false;
        hurried[i] = false;
      };
      if (owed[0]) take(0);
      if (mounted) {
        // One view is drawn in a frame, so of the cameras mounted elsewhere that owe one,
        // the next in turn takes it and the rest wait a frame.
        for (let n = 1; n <= 3; n++) {
          const i = 1 + ((turn + n) % 3);
          if (!owed[i]) continue;
          draw(i);
          take(i);
          turn = i - 1;
          break;
        }
      } else {
        for (let i = 1; i < 4; i++) if (owed[i]) take(i);
      }
      ticks.value.fromArray(tick);
      seeds.value.fromArray(thrown);
      const nowFlake = Math.floor(seconds * SNOW_RATE);
      if (nowFlake !== flakeNo) {
        flakeNo = nowFlake;
        flake.value.set(Math.random() * 64, Math.random() * 64);
      }

      // A drop takes one camera's signal, never the same one twice running.
      age += dt;
      if (dropped(s) && losing < 0 && age >= SETTLE) {
        losing = 0;
        moved = false;
        lostCamera = (lostCamera + 1 + Math.floor(Math.random() * 3)) % 4;
        lostTile.value = lostCamera;
        lossAt.value.set(0.25 + 0.5 * (lostCamera % 2), 0.25 + 0.5 * Math.floor(lostCamera / 2));
      }
      if (losing >= 0) {
        losing += dt;
        const end = 2 * SNOW_SECONDS + LOST_SECONDS;
        const blue = ease(0, still ? 0.3 : SNOW_SECONDS, losing) * (1 - ease(end - (still ? 0.3 : SNOW_SECONDS), end, losing));
        lost.value = blue;
        // Snow as the signal breaks up and as it comes back, never with less motion asked for.
        const going = 1 - ease(SNOW_SECONDS * 0.5, SNOW_SECONDS * 1.2, losing);
        const coming = ease(end - SNOW_SECONDS * 1.2, end - SNOW_SECONDS * 0.5, losing) * (1 - ease(end - SNOW_SECONDS * 0.3, end, losing));
        snow.value = still ? 0 : Math.max(going, coming);
        // While its picture is gone, a camera mounted elsewhere is moved somewhere new.
        if (!moved && losing >= SNOW_SECONDS + LOST_SECONDS / 2) {
          moved = true;
          if (mounted && lostCamera > 0) {
            mount(lostCamera - 1);
            owed[lostCamera] = true;
          }
        }
        if (losing >= end) {
          losing = -1;
          lost.value = 0;
          snow.value = 0;
          lostTile.value = -1;
        }
      }

      const now = new Date();
      const notice = losing >= SNOW_SECONDS * 0.8 && losing <= SNOW_SECONDS + LOST_SECONDS + SNOW_SECONDS * 0.4;
      // The clock in the longest form that fits its quarter.
      const room = resolution.value.x * 0.5 * CLOCK_ROOM;
      const forms = clocksOf(now);
      const clock = forms.find((form) => osd.pixelsOf(form) <= room) ?? forms[forms.length - 1];
      const lines = [JSON.stringify(clock), notice ? lostCamera : -1, ...marked.map((m) => (m > 0 ? 1 : 0))];
      const key = lines.join('|');
      if (key === shown) return;
      shown = key;
      osd.clear();
      for (let i = 0; i < 4; i++) osd.write(`cam${i}`, 0, marked[i] > 0 ? [[`CAM 0${i + 1} `], ['●', RED]] : `CAM 0${i + 1}`);
      osd.write('clock', 0, clock);
      if (notice) osd.write('loss', 0, 'VIDEO LOSS');
      osd.update();
    }

    return {
      output,
      frame,
      dispose: () => {
        memory.dispose();
        halved?.dispose();
        view?.dispose();
        osd.dispose();
      },
    };
  },
};
