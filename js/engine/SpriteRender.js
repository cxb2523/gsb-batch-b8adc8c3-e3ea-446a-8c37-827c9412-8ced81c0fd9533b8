// Frame renderer for the cel-shaded sprite motifs.
//
// A sprite model is built once per recipe (createSpriteModel): it caches the
// palette tones, the painter, a radius fitted so the sprite never leaves the
// frame, the per-seed style variants and the decoration plan that the UI
// settings drive:
//
//   geometry / trace           -> a rotating ring of trace marks around the sprite
//   secondary formation        -> mini satellite sprites on the secondary geometry
//   secondary geometry / trace -> a second, counter-rotating trace ring (hybrid)
//   particle kit / shape       -> the pixel stamps of the loose particles
//   flow                       -> particle motion (outward, inward, rise, fall,
//                                 drift, orbit, pulse) and spin direction
//   power                      -> sprite size, tone brightness and glow strength
//   strict symmetry            -> decorations come in point-symmetric pairs
//   layers / density           -> particle count; symmetry -> trace mark count
//
// drawSpriteFrame() then paints one frame from a loop angle. All buffers are
// reused between frames, and everything is a pure function of the angle.
import {
    Cells, TAU, WHITE, clamp, frac, mix, alpha, getSpritePainter, tonesOf, randomFromSeed, hashString, luma,
    GRID_SIZE as N, GRID_ORIGIN as ORIGIN, GRID_BLOCK as BLOCK
} from './SpriteArt.js?v=4';

const HALF = N / 2;
// Furthest any painted cell may sit from the centre (Chebyshev distance, in
// cells). It leaves room inside the 48-cell grid for the glow to fade out.
export const SPRITE_LIMIT = HALF - 3.5;
const MEASURE_SIZE = 128;
const MEASURE_PHASES = 12;

// -----------------------------------------------------------------------------
// Settings vocabularies.
// -----------------------------------------------------------------------------
const FLOW_CLASSES = {
    out: ['outward', 'forward', 'spoked', 'split', 'crack-out', 'sequential', 'orbit-release', 'bouncing', 'piercing', 'fragmented'],
    in: ['inward', 'locking-spin', 'counter-flow'],
    rise: ['upward', 'rise', 'fountain', 'swirl-rise', 'petal-rise', 'helix-rise', 'column-rise', 'vortex-rise'],
    fall: ['fall', 'diagonal-fall', 'comet-fall'],
    drift: ['drift', 'low-drift', 'lateral-wave', 'lateral-guard', 'wavefront'],
    pulse: ['pulse', 'cell-pulse', 'grid-pulse']
};
const FLOW_CLASS_OF = Object.fromEntries(
    Object.entries(FLOW_CLASSES).flatMap(([group, flows]) => flows.map((flow) => [flow, group]))
);
export const flowClass = (flow) => FLOW_CLASS_OF[flow] || 'orbit';

// Particle stamps: '1' = particle colour, '2' = highlight.
const SHAPE_STAMPS = {
    square: ['11', '11'],
    pebble: ['011', '121', '110'],
    circle: ['0110', '1221', '1111', '0110'],
    diamond: ['00100', '01210', '12221', '01210', '00100'],
    cross: ['101', '020', '101'],
    plus: ['010', '121', '010'],
    spark: ['00100', '00100', '11211', '00100', '00100'],
    triangle: ['00100', '01210', '11111'],
    star: ['10101', '01210', '12221', '01210', '10101'],
    ring: ['0110', '1001', '1001', '0110'],
    hexagon: ['01110', '12221', '12221', '01110'],
    heart: ['01010', '12121', '11111', '01110', '00100'],
    shard: ['0001', '0021', '0210', '1100'],
    streak: ['1', '1', '2'],
    streakUp: ['2', '1', '1'],
    streakH: ['112'],
    chevron: ['10001', '01010', '00100'],
    cluster: ['1101', '0120', '1011']
};

// -----------------------------------------------------------------------------
// Geometry paths: t in [0, 1) -> [x, y, visibility] inside the unit square.
// Open paths fade out at both ends so marks moving along them never pop.
// -----------------------------------------------------------------------------
const polygonPoint = (sides, t, rotation = -Math.PI / 2) => {
    const q = frac(t) * sides;
    const index = Math.floor(q);
    const u = q - index;
    const a0 = rotation + index * TAU / sides;
    const a1 = a0 + TAU / sides;
    return [Math.cos(a0) + (Math.cos(a1) - Math.cos(a0)) * u, Math.sin(a0) + (Math.sin(a1) - Math.sin(a0)) * u, 1];
};
const triangleWave = (value) => 1 - 4 * Math.abs(frac(value + 0.25) - 0.5);
const openWindow = (u) => Math.sin(Math.PI * clamp(u, 0, 1));
const circlePoint = (t, rx = 1, ry = 1) => [Math.cos(TAU * t) * rx, Math.sin(TAU * t) * ry, 1];

const GEOMETRY_PATHS = {
    circle: (t) => circlePoint(t),
    ellipse: (t) => circlePoint(t, 1, 0.58),
    clover: (t) => {
        const r = 0.55 + 0.45 * Math.abs(Math.cos(2 * TAU * t));
        return [Math.cos(TAU * t) * r, Math.sin(TAU * t) * r, 1];
    },
    fan: (t) => {
        const th = -Math.PI / 2 + (t - 0.5) * Math.PI * 1.15;
        return [Math.cos(th), Math.sin(th), openWindow(t)];
    },
    'split-fan': (t) => {
        const half = t < 0.5 ? 0 : 1;
        const u = t * 2 - half;
        const th = (half ? 0 : Math.PI) + (u - 0.5) * Math.PI * 0.75;
        return [Math.cos(th), Math.sin(th), openWindow(u)];
    },
    star: (t, model) => {
        const points = model.symmetry;
        const q = frac(t) * points * 2;
        const index = Math.floor(q);
        const u = q - index;
        const r0 = index % 2 ? 0.5 : 1;
        const r1 = index % 2 ? 1 : 0.5;
        const a0 = -Math.PI / 2 + index * Math.PI / points;
        const a1 = a0 + Math.PI / points;
        const x0 = Math.cos(a0) * r0;
        const y0 = Math.sin(a0) * r0;
        return [x0 + (Math.cos(a1) * r1 - x0) * u, y0 + (Math.sin(a1) * r1 - y0) * u, 1];
    },
    crosswave: (t) => {
        const r = 0.42 + 0.58 * Math.abs(Math.cos(2 * TAU * t)) ** 3;
        return [Math.cos(TAU * t) * r, Math.sin(TAU * t) * r, 1];
    },
    spiral: (t) => {
        const r = 0.3 + 0.7 * t;
        return [Math.cos(TAU * 1.25 * t) * r, Math.sin(TAU * 1.25 * t) * r, openWindow(t)];
    },
    diamond: (t) => polygonPoint(4, t),
    square: (t) => {
        const [x, y] = polygonPoint(4, t, -Math.PI / 4);
        return [x * 1.3, y * 1.3, 1];
    },
    triangle: (t) => polygonPoint(3, t),
    polygon: (t, model) => polygonPoint(model.sides, t),
    wave: (t) => {
        const r = 0.86 + 0.14 * Math.sin(6 * TAU * t);
        return [Math.cos(TAU * t) * r, Math.sin(TAU * t) * r, 1];
    },
    twin: (t) => {
        const side = t < 0.5 ? -1 : 1;
        const u = t * 2 - (t < 0.5 ? 0 : 1);
        return [side * 0.52 + Math.cos(TAU * u) * 0.46, Math.sin(TAU * u) * 0.46, 1];
    },
    diagonal: (t) => [-0.9 + 1.8 * t, -0.9 + 1.8 * t, openWindow(t)],
    bolt: (t) => [0.36 * triangleWave(t * 2.5), -1 + 2 * t, openWindow(t)],
    zigzag: (t) => [-1 + 2 * t, 0.36 * triangleWave(t * 3), openWindow(t)],
    line: (t) => [-1 + 2 * t, 0, openWindow(t)],
    staircase: (t) => {
        const step = t * 4;
        const lift = Math.floor(step) + clamp((frac(step) - 0.5) * 3 + 0.5, 0, 1);
        return [-0.9 + 1.8 * t, 0.9 - lift * 0.45, openWindow(t)];
    },
    orbitals: (t) => {
        const index = Math.floor(frac(t) * 3);
        const u = frac(t) * 3 - index;
        const centre = -Math.PI / 2 + index * TAU / 3;
        return [Math.cos(centre) * 0.6 + Math.cos(TAU * u) * 0.38, Math.sin(centre) * 0.6 + Math.sin(TAU * u) * 0.38, 1];
    },
    crescent: (t) => {
        const th = Math.PI * (0.35 + 1.3 * t);
        return [Math.cos(th), Math.sin(th), openWindow(t)];
    },
    bow: (t) => {
        const th = Math.PI * (0.12 + 0.76 * t);
        return [Math.cos(th), Math.sin(th), openWindow(t)];
    },
    lattice: (t) => {
        const [x, y] = polygonPoint(4, t, -Math.PI / 4);
        return [x * 1.3, y * 1.3, 0.55 + 0.45 * Math.abs(Math.cos(TAU * 2 * t))];
    },
    helix: (t, model, strand = 0) => [0.5 * Math.sin(TAU * (2 * t + strand * 0.5)), -1 + 2 * t, openWindow(t)],
    hourglass: (t) => [0.62 * Math.sin(2 * TAU * t), Math.sin(TAU * t), 1]
};
const OPEN_GEOMETRIES = new Set(['fan', 'split-fan', 'spiral', 'diagonal', 'bolt', 'zigzag', 'line', 'staircase', 'crescent', 'bow', 'helix']);
// Satellites need closed orbits; open geometries map to a matching loop.
const SATELLITE_ORBITS = {
    fan: (t) => circlePoint(t),
    'split-fan': (t) => circlePoint(t, 1, 0.7),
    spiral: (t) => circlePoint(t),
    diagonal: (t) => {
        const [x, y] = circlePoint(t, 1, 0.35);
        return [(x - y) * 0.707, (x + y) * 0.707, 1];
    },
    bolt: (t) => circlePoint(t, 0.4, 1),
    helix: (t) => circlePoint(t, 0.4, 1),
    zigzag: (t) => circlePoint(t, 1, 0.4),
    line: (t) => circlePoint(t, 1, 0.3),
    staircase: (t) => circlePoint(t, 1, 0.5),
    crescent: (t) => circlePoint(t),
    bow: (t) => circlePoint(t, 1, 0.6)
};
const pathFor = (geometry) => GEOMETRY_PATHS[geometry] || GEOMETRY_PATHS.circle;

// -----------------------------------------------------------------------------
// Trace marks.
// -----------------------------------------------------------------------------
const TRACE_MARKS = {
    pixels: (g, x, y, m) => g.dot(x, y, m.color),
    dashes: (g, x, y, m) => g.line(x - m.tx * 1.2, y - m.ty * 1.2, x + m.tx * 1.2, y + m.ty * 1.2, m.color),
    shards: (g, x, y, m) => (m.index % 2 ? g.diamond(x, y, m.color, 1) : g.dot(x, y, m.hi)),
    clusters: (g, x, y, m) => g.stamp(x, y, ['11', '12'], m.color, m.hi),
    sparks: (g, x, y, m) => {
        if (m.twinkle > 0.45) g.cross(x, y, m.color, 1);
        g.dot(x, y, m.twinkle > 0.45 ? m.hi : m.color);
    },
    chain: (g, x, y, m) => g.hollow(x, y, m.color),
    streaks: (g, x, y, m) => {
        for (let k = 0; k < 4; k += 1) {
            g.dot(x - m.tx * k * m.spin, y - m.ty * k * m.spin, k ? alpha(m.color, 1 - k * 0.24) : m.hi);
        }
    },
    paired: (g, x, y, m) => {
        g.dot(x + m.ty * 1.1, y - m.tx * 1.1, m.color);
        g.dot(x - m.ty * 1.1, y + m.tx * 1.1, m.hi);
    },
    checker: (g, x, y, m) => g.stamp(x, y, m.index % 2 ? ['10', '01'] : ['01', '10'], m.color, m.hi),
    spray: (g, x, y, m) => {
        const h = m.salt;
        g.dot(x, y, m.color);
        g.dot(x + ((h & 3) - 1.5), y + (((h >> 2) & 3) - 1.5), m.hi);
        if (m.twinkle > 0.3) g.dot(x - (((h >> 4) & 3) - 1.5), y - (((h >> 6) & 3) - 1.5), m.color);
    },
    beads: (g, x, y, m) => g.stamp(x, y, ['12', '11'], m.color, m.hi)
};

const drawTrace = (model, g, a, ring) => {
    const { style, path, radius, count, spin, tones, opacity } = ring;
    const mark = TRACE_MARKS[style] || TRACE_MARKS.pixels;
    const limit = SPRITE_LIMIT - 1.2;
    const breathe = model.flowClass === 'pulse' ? 0.93 + 0.07 * Math.sin(a * 2) : 1;
    const travel = spin * a / TAU;
    const info = { color: null, hi: null, tx: 0, ty: 0, index: 0, twinkle: 0, salt: 0, spin };
    for (let k = 0; k < count; k += 1) {
        const t = frac(k / count + travel);
        const strand = k % 2;
        const [px, py, visible] = path(t, model, strand);
        if (visible < 0.3) continue;
        const [nx, ny] = path(frac(t + 0.004), model, strand);
        let tx = nx - px;
        let ty = ny - py;
        const len = Math.hypot(tx, ty) || 1;
        tx /= len; ty /= len;
        const x = clamp(px * radius * breathe, -limit, limit);
        const y = clamp(py * radius * breathe, -limit, limit);
        info.color = alpha(tones[k % 2], opacity);
        info.hi = alpha(mix(tones[k % 2], WHITE, 0.55), opacity);
        info.tx = tx; info.ty = ty; info.index = k;
        info.twinkle = 0.5 + 0.5 * Math.sin(a * 2 + k * 2.4);
        info.salt = hashString(`${k}`) ^ model.seed;
        if (visible < 0.6) g.dot(x, y, info.color);
        else mark(g, x, y, info);
    }
};

// -----------------------------------------------------------------------------
// Particles.
// -----------------------------------------------------------------------------
const buildParticles = (recipe, model, rng) => {
    const shapes = Array.isArray(recipe.particleShapes) && recipe.particleShapes.length ? recipe.particleShapes : ['square'];
    const strict = recipe.strictSymmetry !== false;
    let count = clamp(Math.round((3 + (recipe.layers || 2)) * (recipe.density || 1)), 4, 12);
    if (strict && count % 2) count += 1;
    const base = strict ? count / 2 : count;
    const list = [];
    for (let k = 0; k < base; k += 1) {
        const particle = {
            shape: shapes[k % shapes.length],
            phase: (k + 0.5 + (rng() - 0.5) * 0.4) / base,
            lane: rng(),
            angle: (k + rng() * 0.6) * TAU / base,
            tone: k % 3,
            mirror: false
        };
        list.push(particle);
        if (strict) list.push({ ...particle, mirror: true, tone: (k + 1) % 3 });
    }
    return list;
};

const particlePosition = (model, particle, a) => {
    const { body, flowClass: kind } = model;
    const reach = SPRITE_LIMIT - 1.5;
    const u = frac(particle.phase + model.turns * a / TAU);
    const sign = particle.mirror ? -1 : 1;
    let x = 0;
    let y = 0;
    let life = Math.sin(Math.PI * u);
    if (kind === 'out' || kind === 'in') {
        const v = kind === 'in' ? 1 - u : u;
        const r = body * 0.55 + (reach - body * 0.55) * v;
        const th = particle.angle + model.dir * 0.35 * v;
        x = Math.cos(th) * r;
        y = Math.sin(th) * r;
    } else if (kind === 'rise' || kind === 'fall') {
        const spread = Math.min(reach, body * 1.15);
        const lane = (particle.lane * 2 - 1) * spread;
        const v = kind === 'fall' ? u : 1 - u;
        y = -reach + 2 * reach * v;
        x = lane + Math.sin(u * TAU + particle.angle) * 1.6;
        if (model.flow === 'diagonal-fall' || model.flow === 'comet-fall') x = lane * 0.6 + (0.5 - u) * reach * 0.9;
        // Mirrored partners swap sides but keep the vertical travel direction.
        return [particle.mirror ? -x : x, y, life];
    } else if (kind === 'drift') {
        const v = model.dir > 0 ? u : 1 - u;
        x = -reach + 2 * reach * v;
        const low = model.flow === 'low-drift';
        y = (low ? 0.55 + 0.4 * particle.lane : (particle.lane * 2 - 1)) * reach * 0.9 + Math.sin(u * TAU * 2 + particle.angle) * 1.2;
    } else {
        const radius = body * 0.92 + (reach - body * 0.92) * particle.lane;
        const breathe = kind === 'pulse' ? 0.86 + 0.14 * Math.sin(a * 2 + particle.angle) : 1;
        const th = particle.angle + model.dir * a * (particle.lane > 0.5 ? 1 : 2);
        x = Math.cos(th) * radius * breathe;
        y = Math.sin(th) * radius * breathe * (model.flow === 'lane-orbit' ? 0.6 : 1);
        life = 0.75 + 0.25 * Math.sin(a * 2 + particle.angle * 3);
    }
    if (particle.mirror) { x = -x; y = -y; }
    return [x, y, life];
};

const drawParticles = (model, g, a) => {
    const vertical = model.flowClass === 'rise' || model.flowClass === 'fall';
    for (const particle of model.particles) {
        const [px, py, life] = particlePosition(model, particle, a);
        if (life < 0.2) continue;
        const color = model.particleTones[particle.tone];
        const hi = mix(color, WHITE, 0.55);
        let shape = particle.shape;
        if (shape === 'streak') shape = !vertical ? 'streakH' : model.flowClass === 'rise' ? 'streakUp' : 'streak';
        const rows = SHAPE_STAMPS[shape] || SHAPE_STAMPS.square;
        const reach = SPRITE_LIMIT - Math.ceil(Math.max(rows.length, rows[0].length) / 2);
        const x = clamp(px, -reach, reach);
        const y = clamp(py, -reach, reach);
        if (life < 0.5) g.dot(x, y, color);
        else g.stamp(x, y, rows, color, hi);
    }
};

// -----------------------------------------------------------------------------
// Satellites (secondary formation): a 3x downsampled copy of another sprite.
// -----------------------------------------------------------------------------
const MINI = N / 3;
const downsample = (cells, mini) => {
    const d = cells.data;
    mini.fill(0);
    for (let bj = 0; bj < MINI; bj += 1) {
        for (let bi = 0; bi < MINI; bi += 1) {
            let solid = 0;
            let pick = -1;
            for (let dj = 0; dj < 3; dj += 1) {
                for (let di = 0; di < 3; di += 1) {
                    const k = ((bj * 3 + dj) * N + bi * 3 + di) * 4;
                    if (d[k + 3] > 110) {
                        solid += 1;
                        if (pick < 0 || (di === 1 && dj === 1)) pick = k;
                    }
                }
            }
            if (solid < 4) continue;
            const m = (bj * MINI + bi) * 4;
            mini[m] = d[pick]; mini[m + 1] = d[pick + 1]; mini[m + 2] = d[pick + 2]; mini[m + 3] = 255;
        }
    }
};

const stampMini = (g, mini, cx, cy) => {
    const i0 = Math.round(cx + HALF - MINI / 2);
    const j0 = Math.round(cy + HALF - MINI / 2);
    const color = [0, 0, 0];
    for (let j = 0; j < MINI; j += 1) {
        for (let i = 0; i < MINI; i += 1) {
            const m = (j * MINI + i) * 4;
            if (!mini[m + 3]) continue;
            color[0] = mini[m]; color[1] = mini[m + 1]; color[2] = mini[m + 2];
            g.put(i0 + i, j0 + j, color);
        }
    }
};

const satellitePositions = (model, a) => {
    const sat = model.satellite;
    const reach = SPRITE_LIMIT - 5.5;
    const out = [];
    for (let k = 0; k < sat.count; k += 1) {
        const t = frac(k / sat.count + 0.125 - model.dir * a / TAU);
        const [px, py] = sat.path(t, model, 0);
        out.push([clamp(px * sat.radius, -reach, reach), clamp(py * sat.radius, -reach, reach), py < -0.05]);
    }
    return out;
};

// -----------------------------------------------------------------------------
// Fitting: measure the painted extent over a full cycle on a large grid and
// scale the painter radius until the sprite fits its target half-size.
// -----------------------------------------------------------------------------
let measureCells;
const fitCache = new Map();

const paintBody = (g, painter, tones, R, angle, recipe, seed) => {
    const state = {
        g, T: tones, R, a: angle, f: frac(angle / TAU), dir: recipe.direction || 1,
        rng: randomFromSeed(seed), recipe, glow: null
    };
    state.glow = [tones[2], 1.6];
    g.scan = Math.min(g.h - 1, Math.ceil(R * 2.6 + 6));
    painter(state);
    return state.glow;
};

const measureExtent = (painter, tones, R, recipe, seed, phases = MEASURE_PHASES) => {
    measureCells ||= new Cells(MEASURE_SIZE);
    const g = measureCells;
    const h = g.h;
    let extent = 0;
    for (let p = 0; p < phases; p += 1) {
        g.clear();
        paintBody(g, painter, tones, R, (p + 0.37) * TAU / phases, recipe, seed);
        const d = g.data;
        for (let j = 1; j < g.n - 1; j += 1) {
            const dy = Math.abs(j + 0.5 - h);
            for (let i = 1; i < g.n - 1; i += 1) {
                if (d[(j * g.n + i) * 4 + 3] < 40) continue;
                const reach = Math.max(dy, Math.abs(i + 0.5 - h));
                if (reach > extent) extent = reach;
            }
        }
    }
    return extent;
};

const fitRadius = (motif, painter, tones, recipe, seed, target) => {
    const key = `${motif}|${seed}|${target.toFixed(2)}|${recipe.symmetry}|${recipe.direction}`;
    if (fitCache.has(key)) return fitCache.get(key);
    // Coarse search on a few phases, then a full-cycle check.
    const coarse = 5;
    let R = 12;
    let extent = measureExtent(painter, tones, R, recipe, seed, coarse);
    for (let step = 0; step < 3; step += 1) {
        if (extent <= target && extent >= target * 0.95) break;
        R = clamp(R * target / Math.max(1, extent), 3.5, 24);
        extent = measureExtent(painter, tones, R, recipe, seed, coarse);
    }
    extent = measureExtent(painter, tones, R, recipe, seed);
    // Fixed-size accents do not scale with R, so shrink until it really fits.
    for (let guard = 0; guard < 6 && extent > target && R > 3.5; guard += 1) {
        R = Math.max(3.5, R * Math.min(0.96, target / extent));
        extent = measureExtent(painter, tones, R, recipe, seed);
    }
    if (fitCache.size > 600) fitCache.delete(fitCache.keys().next().value);
    fitCache.set(key, R);
    return R;
};

// -----------------------------------------------------------------------------
// Per-seed style variants.
// -----------------------------------------------------------------------------
const saturate = (color, amount) => {
    const l = luma(color);
    return color.map((value) => clamp(Math.round(l + (value - l) * amount), 0, 255));
};

const TONE_STYLES = ['standard', 'standard', 'vivid', 'pastel', 'deep'];
const styleTones = (tones, style, brightness) => {
    let out = tones.map((tone) => tone.slice(0, 3));
    if (style === 'vivid') out = out.map((tone, index) => (index > 0 && index < 4 ? saturate(tone, 1.3) : tone));
    if (style === 'pastel') out = out.map((tone, index) => mix(tone, WHITE, index < 3 ? 0.2 : 0.08));
    if (style === 'deep') out = out.map((tone, index) => (index > 0 && index < 4 ? mix(tone, out[4], 0.2) : tone));
    if (brightness > 1) out = out.map((tone, index) => (index < 3 ? mix(tone, WHITE, (brightness - 1) * 1.6) : tone));
    if (brightness < 1) out = out.map((tone, index) => (index > 0 ? mix(tone, out[4], (1 - brightness) * 0.9) : tone));
    return out;
};

const flipHorizontal = (cells) => {
    const d = cells.data;
    const n = cells.n;
    for (let j = 0; j < n; j += 1) {
        for (let i = 0; i < n / 2; i += 1) {
            const a = (j * n + i) * 4;
            const b = (j * n + n - 1 - i) * 4;
            for (let ch = 0; ch < 4; ch += 1) {
                const swap = d[a + ch];
                d[a + ch] = d[b + ch];
                d[b + ch] = swap;
            }
        }
    }
};

const outlineScratch = new Uint8Array(N * N);
const addOutline = (cells, color) => {
    const d = cells.data;
    outlineScratch.fill(0);
    for (let j = 1; j < N - 1; j += 1) {
        for (let i = 1; i < N - 1; i += 1) {
            const k = j * N + i;
            if (d[k * 4 + 3] > 0) continue;
            if (d[(k - 1) * 4 + 3] > 150 || d[(k + 1) * 4 + 3] > 150 || d[(k - N) * 4 + 3] > 150 || d[(k + N) * 4 + 3] > 150) {
                outlineScratch[k] = 1;
            }
        }
    }
    for (let k = 0; k < N * N; k += 1) {
        if (!outlineScratch[k]) continue;
        d[k * 4] = color[0]; d[k * 4 + 1] = color[1]; d[k * 4 + 2] = color[2]; d[k * 4 + 3] = 235;
    }
};

// -----------------------------------------------------------------------------
// Model.
// -----------------------------------------------------------------------------
export const createSpriteModel = (recipe, motif, { secondaryMotif = null } = {}) => {
    const seed = (recipe.seed >>> 0) || 1;
    const rng = randomFromSeed(seed ^ 0x5bd1e995 ^ hashString(motif));
    const strict = recipe.strictSymmetry !== false;
    const brightness = clamp(Number(recipe.brightness) || 1, 0.7, 1.2);
    const tones = styleTones(tonesOf(recipe), TONE_STYLES[Math.floor(rng() * TONE_STYLES.length)], brightness);
    const outline = rng() < 0.42;
    const mirror = rng() < 0.5;
    const hybrid = Boolean(recipe.hybrid && secondaryMotif);
    const sizeK = clamp(0.62 + 0.38 * (Number(recipe.scale) || 1), 0.86, 1.06);
    const body = SPRITE_LIMIT * (hybrid ? 0.7 : 0.8) * sizeK;
    const painter = getSpritePainter(motif);
    const bodySeed = (seed ^ hashString(motif)) >>> 0;
    const R = fitRadius(motif, painter, tones, recipe, bodySeed, body - (outline ? 1 : 0));
    const symmetry = clamp(Math.round(recipe.symmetry || 6), 3, 12);
    const sidesRaw = clamp(Math.round(recipe.geometrySides || 6), 3, 10);
    const model = {
        recipe, motif, seed, painter, tones, R, body, bodySeed, outline, mirror, hybrid, brightness,
        outlineColor: mix(tones[4], [0, 0, 0], 0.35),
        symmetry,
        sides: strict && sidesRaw % 2 ? sidesRaw + 1 : sidesRaw,
        dir: recipe.direction === -1 ? -1 : 1,
        turns: recipe.loopTurns === 2 ? 2 : 1,
        flow: recipe.flow,
        flowClass: flowClass(recipe.flow),
        glowGain: brightness * brightness,
        particleTones: [tones[0], tones[1], mix(tones[1], tones[2], 0.4)],
        rings: [],
        satellite: null,
        particles: []
    };
    const denseTrace = ['pixels', 'spray', 'checker'].includes(recipe.traceStyle);
    model.rings.push({
        style: recipe.traceStyle,
        path: pathFor(recipe.geometry),
        radius: Math.min(SPRITE_LIMIT - 1.5, body + 2.2),
        count: clamp(symmetry * (denseTrace ? 2 : 1), 4, 16),
        spin: model.dir,
        tones: [tones[1], tones[0]],
        opacity: 1
    });
    if (hybrid) {
        model.rings.push({
            style: recipe.secondaryTraceStyle,
            path: pathFor(recipe.secondaryGeometry),
            radius: SPRITE_LIMIT - 1.2,
            count: clamp(strict ? symmetry : symmetry + 1, 4, 14),
            spin: -model.dir,
            tones: [mix(tones[1], tones[2], 0.5), tones[1]],
            opacity: 0.9
        });
        const satelliteSeed = (seed ^ hashString(secondaryMotif) ^ 0x2545f491) >>> 0;
        const satellitePainter = getSpritePainter(secondaryMotif);
        const geometry = recipe.secondaryGeometry;
        const satR = fitRadius(secondaryMotif, satellitePainter, tones, recipe, satelliteSeed, 15);
        model.satellite = {
            motif: secondaryMotif,
            painter: satellitePainter,
            seed: satelliteSeed,
            R: satR,
            path: SATELLITE_ORBITS[geometry] || pathFor(geometry),
            radius: SPRITE_LIMIT - MINI / 2 + 2.5,
            count: geometry === 'orbitals' ? 3 : (strict || geometry === 'twin') ? 2 : 1
        };
    }
    model.particles = buildParticles(recipe, model, rng);
    return model;
};

// -----------------------------------------------------------------------------
// Frame drawing.
// -----------------------------------------------------------------------------
let buffers;
const makeCanvas = () => {
    const canvas = typeof document !== 'undefined' ? document.createElement('canvas') : new OffscreenCanvas(N, N);
    canvas.width = N;
    canvas.height = N;
    return canvas;
};
const getBuffers = () => {
    if (buffers) return buffers;
    const spriteCanvas = makeCanvas();
    const glowCanvas = makeCanvas();
    buffers = {
        main: new Cells(N),
        body: new Cells(N),
        extra: new Cells(N),
        mini: new Uint8ClampedArray(MINI * MINI * 4),
        field: new Float32Array(N * N),
        scratch: new Float32Array(N * N),
        spriteCanvas,
        glowCanvas,
        spriteContext: spriteCanvas.getContext('2d'),
        glowContext: glowCanvas.getContext('2d'),
        spriteImage: new ImageData(N, N),
        glowImage: new ImageData(N, N)
    };
    return buffers;
};

const BLUR_RADIUS = 3;
const boxBlur = (field, scratch) => {
    const size = BLUR_RADIUS * 2 + 1;
    for (let j = 0; j < N; j += 1) {
        const row = j * N;
        let sum = 0;
        for (let i = 0; i <= BLUR_RADIUS; i += 1) sum += field[row + i];
        for (let i = 0; i < N; i += 1) {
            scratch[row + i] = sum / size;
            const add = i + BLUR_RADIUS + 1;
            const drop = i - BLUR_RADIUS;
            if (add < N) sum += field[row + add];
            if (drop >= 0) sum -= field[row + drop];
        }
    }
    for (let i = 0; i < N; i += 1) {
        let sum = 0;
        for (let j = 0; j <= BLUR_RADIUS; j += 1) sum += scratch[j * N + i];
        for (let j = 0; j < N; j += 1) {
            field[j * N + i] = sum / size;
            const add = j + BLUR_RADIUS + 1;
            const drop = j - BLUR_RADIUS;
            if (add < N) sum += scratch[add * N + i];
            if (drop >= 0) sum -= scratch[drop * N + i];
        }
    }
};

const buildGlow = (b, color, gain) => {
    const { field, scratch } = b;
    const source = b.main.data;
    for (let k = 0; k < N * N; k += 1) field[k] = source[k * 4 + 3] / 255;
    boxBlur(field, scratch);
    boxBlur(field, scratch);
    boxBlur(field, scratch);
    const out = b.glowImage.data;
    for (let j = 0; j < N; j += 1) {
        for (let i = 0; i < N; i += 1) {
            const edge = Math.min(1, Math.min(i, j, N - 1 - i, N - 1 - j) / 5);
            const v = Math.min(1, field[j * N + i] * gain) ** 1.5 * 0.72 * edge;
            const k = (j * N + i) * 4;
            out[k] = color[0]; out[k + 1] = color[1]; out[k + 2] = color[2]; out[k + 3] = v * 255;
        }
    }
};

const renderBody = (model, cells, angle) => {
    cells.clear();
    const glow = paintBody(cells, model.painter, model.tones, model.R, angle, model.recipe, model.bodySeed);
    if (model.mirror) flipHorizontal(cells);
    if (model.outline) addOutline(cells, model.outlineColor);
    return glow;
};

/**
 * Paints one frame. `angle` is the loop angle (whole turns per cycle);
 * options: { echo: ghost-trail offset in radians or 0, glowBoost: multiplier }.
 */
export const drawSpriteFrame = (context, model, angle, { echo = 0, glowBoost = 1 } = {}) => {
    const b = getBuffers();
    const { main, body, extra } = b;
    main.clear();

    let satellites = null;
    if (model.satellite) {
        const sat = model.satellite;
        extra.clear();
        paintBody(extra, sat.painter, model.tones, sat.R, angle, model.recipe, sat.seed);
        downsample(extra, b.mini);
        satellites = satellitePositions(model, angle);
        for (const [x, y, behind] of satellites) if (behind) stampMini(main, b.mini, x, y);
    }

    for (let index = model.rings.length - 1; index >= 0; index -= 1) drawTrace(model, main, angle, model.rings[index]);
    drawParticles(model, main, angle);

    if (echo) {
        renderBody(model, extra, angle - echo);
        main.over(extra, 0.36);
    }
    const glow = renderBody(model, body, angle);
    main.over(body, 1);

    if (satellites) for (const [x, y, behind] of satellites) if (!behind) stampMini(main, b.mini, x, y);

    // Pull the halo colour toward a saturated mid tone so very light palettes
    // (frost, radiance) still read as a coloured glow instead of white fog.
    const glowColor = mix(glow[0], model.tones[2], 0.45);
    const gain = glow[1] * model.glowGain * glowBoost * (0.88 + 0.12 * Math.sin(angle));
    buildGlow(b, glowColor, gain);
    b.glowContext.putImageData(b.glowImage, 0, 0);
    b.spriteImage.data.set(main.data);
    b.spriteContext.putImageData(b.spriteImage, 0, 0);

    const size = N * BLOCK;
    const previousSmoothing = context.imageSmoothingEnabled;
    context.globalAlpha = 1;
    context.imageSmoothingEnabled = true;
    context.drawImage(b.glowCanvas, ORIGIN, ORIGIN, size, size);
    context.imageSmoothingEnabled = false;
    context.drawImage(b.spriteCanvas, ORIGIN, ORIGIN, size, size);
    context.imageSmoothingEnabled = previousSmoothing;
};
