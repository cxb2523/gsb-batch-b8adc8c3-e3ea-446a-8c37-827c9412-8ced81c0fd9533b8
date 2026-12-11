// Cel-shaded sprite painters, the cell buffer and the motif registry.
//
// Every motif is painted as a filled shape on a 48x48 logical grid (one cell =
// 3x3 pixels of the 160x160 canvas): flat colour bands with hard pixel edges
// and a few loose accents (bubbles, sparks, embers). SpriteRender.js fits the
// size, adds the settings-driven decorations and composites the glow.
// The look follows classic game-ready pixel FX sheets: each effect has its own
// silhouette (orb, wave, flame, bolt, crescent, gem, ...), not just a ball.
//
// Everything is a pure function of the loop angle (a full number of turns), so
// frame(0) === frame(duration). All colours come from the recipe palette
// (sorted light -> dark), so the element selector recolours every sprite.
export const TAU = Math.PI * 2;
const N = 48;
const ORIGIN = 8;
const BLOCK = 3;
export const WHITE = [255, 255, 255];

export const clamp = (value, low, high) => Math.max(low, Math.min(value, high));
export const frac = (value) => value - Math.floor(value);
export const angDist = (a, b) => Math.abs(((a - b + Math.PI) % TAU + TAU) % TAU - Math.PI);

const randomFromSeed = (seed) => {
    let state = seed >>> 0;
    return () => {
        state += 0x6d2b79f5;
        let value = state;
        value = Math.imul(value ^ value >>> 15, value | 1);
        value ^= value + Math.imul(value ^ value >>> 7, value | 61);
        return ((value ^ value >>> 14) >>> 0) / 4294967296;
    };
};

const hashString = (text) => {
    let hash = 0x811c9dc5;
    for (let index = 0; index < text.length; index += 1) {
        hash ^= text.charCodeAt(index);
        hash = Math.imul(hash, 0x01000193);
    }
    return hash >>> 0;
};

// -----------------------------------------------------------------------------
// Colour helpers.
// -----------------------------------------------------------------------------
const rgbCache = new Map();
const rgb = (hex) => {
    let cached = rgbCache.get(hex);
    if (cached) return cached;
    let text = String(hex ?? '').replace('#', '').trim();
    if (text.length === 3) text = text.split('').map((ch) => ch + ch).join('');
    cached = [0, 2, 4].map((offset) => parseInt(text.slice(offset, offset + 2), 16) || 0);
    rgbCache.set(hex, cached);
    return cached;
};
export const mix = (from, to, amount) => from.map((value, index) => Math.round(value + (to[index] - value) * amount)).slice(0, 3);
export const alpha = (color, value) => [color[0], color[1], color[2], Math.round(clamp(value, 0, 1) * 255)];
const luma = (color) => 0.299 * color[0] + 0.587 * color[1] + 0.114 * color[2];

const FALLBACK = ['#ffffff', '#ef8dff', '#a855f7', '#6422b8', '#20083d'];
// Tones sorted light -> dark: T[0] highlight ... T[4] deepest shadow. Recipes may
// swap palette entries for variety; sorting keeps every sprite's shading valid.
const tonesOf = (recipe) => {
    const source = Array.isArray(recipe.palette) && recipe.palette.length ? recipe.palette : FALLBACK;
    const tones = source.map(rgb).sort((left, right) => luma(right) - luma(left));
    while (tones.length < 5) tones.push(tones[tones.length - 1]);
    return tones;
};

// -----------------------------------------------------------------------------
// Square cell buffer (48x48 for display, larger for measuring) with blending and
// a few pixel primitives. Coordinates passed to the primitives are relative to
// the sprite centre, in cells.
// -----------------------------------------------------------------------------
export class Cells {
    constructor(size = N) {
        this.n = size;
        this.h = size / 2;
        this.data = new Uint8ClampedArray(size * size * 4);
        // Half-size of the window full-grid paint() calls scan; the renderer
        // narrows it to the sprite's reach so large measuring grids stay cheap.
        this.scan = this.h;
    }

    clear() {
        this.data.fill(0);
        return this;
    }

    put(i, j, color) {
        const n = this.n;
        if (i < 1 || j < 1 || i > n - 2 || j > n - 2) return;
        const d = this.data;
        const k = (j * n + i) * 4;
        const a = color.length > 3 ? color[3] : 255;
        if (a >= 255 || d[k + 3] === 0) {
            d[k] = color[0]; d[k + 1] = color[1]; d[k + 2] = color[2]; d[k + 3] = a;
            return;
        }
        if (a <= 0) return;
        const na = a / 255;
        const oa = d[k + 3] / 255;
        const out = na + oa * (1 - na);
        for (let ch = 0; ch < 3; ch += 1) d[k + ch] = (color[ch] * na + d[k + ch] * oa * (1 - na)) / out;
        d[k + 3] = out * 255;
    }

    paint(fn) {
        this.paintBox(0, 0, this.scan, this.scan, fn);
    }

    // Bounded variants avoid scanning the full grid for small shapes.
    paintBox(cx, cy, rx, ry, fn) {
        const n = this.n;
        const h = this.h;
        const i0 = Math.max(1, Math.floor(cx - rx + h));
        const i1 = Math.min(n - 2, Math.ceil(cx + rx + h));
        const j0 = Math.max(1, Math.floor(cy - ry + h));
        const j1 = Math.min(n - 2, Math.ceil(cy + ry + h));
        for (let j = j0; j <= j1; j += 1) {
            for (let i = i0; i <= i1; i += 1) {
                const color = fn(i + 0.5 - h, j + 0.5 - h);
                if (color) this.put(i, j, color);
            }
        }
    }

    dot(x, y, color) {
        this.put(Math.floor(x + this.h), Math.floor(y + this.h), color);
    }

    rect(x, y, w, h, color) {
        const i0 = Math.round(x + this.h);
        const j0 = Math.round(y + this.h);
        for (let j = 0; j < h; j += 1) for (let i = 0; i < w; i += 1) this.put(i0 + i, j0 + j, color);
    }

    disc(cx, cy, r, color) {
        this.paintBox(cx, cy, r + 1, r + 1, (x, y) => (Math.hypot(x - cx, y - cy) <= r ? color : null));
    }

    ellipse(cx, cy, rx, ry, color) {
        this.paintBox(cx, cy, rx + 1, ry + 1, (x, y) => ((((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2) <= 1 ? color : null));
    }

    ringOutline(cx, cy, rx, ry, color, thick = 1) {
        const r = Math.max(rx, ry);
        this.paintBox(cx, cy, rx + 2, ry + 2, (x, y) => {
            const u = Math.hypot((x - cx) / rx, (y - cy) / ry) * r;
            return Math.abs(u - r) <= thick / 2 ? color : null;
        });
    }

    line(x0, y0, x1, y1, color) {
        const steps = Math.max(1, Math.ceil(Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0)) * 1.5));
        for (let step = 0; step <= steps; step += 1) {
            const t = step / steps;
            this.dot(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, color);
        }
    }

    // 3x3 hollow square (the little "bubble" accent).
    hollow(x, y, color) {
        const i = Math.floor(x + this.h);
        const j = Math.floor(y + this.h);
        for (let dj = -1; dj <= 1; dj += 1) {
            for (let di = -1; di <= 1; di += 1) if (di || dj) this.put(i + di, j + dj, color);
        }
    }

    // Small diamond / plus-shaped spark.
    diamond(x, y, color, size = 1) {
        const i = Math.floor(x + this.h);
        const j = Math.floor(y + this.h);
        for (let dj = -size; dj <= size; dj += 1) {
            for (let di = -size; di <= size; di += 1) if (Math.abs(di) + Math.abs(dj) <= size) this.put(i + di, j + dj, color);
        }
    }

    cross(x, y, color, arm = 2) {
        const i = Math.floor(x + this.h);
        const j = Math.floor(y + this.h);
        for (let k = -arm; k <= arm; k += 1) { this.put(i + k, j, color); this.put(i, j + k, color); }
    }

    // Stamps a small pattern ('1' = colour, '2' = highlight) centred on (x, y).
    stamp(x, y, rows, color, highlight) {
        const i0 = Math.floor(x + this.h) - (rows[0].length >> 1);
        const j0 = Math.floor(y + this.h) - (rows.length >> 1);
        for (let j = 0; j < rows.length; j += 1) {
            const row = rows[j];
            for (let i = 0; i < row.length; i += 1) {
                const cell = row.charCodeAt(i);
                if (cell === 49) this.put(i0 + i, j0 + j, color);
                else if (cell === 50) this.put(i0 + i, j0 + j, highlight);
            }
        }
    }

    // Alpha-composites another buffer of the same size on top of this one.
    over(source, opacity = 1) {
        const s = source.data;
        const color = [0, 0, 0, 0];
        const n = this.n;
        for (let k = 0, p = 0; k < s.length; k += 4, p += 1) {
            if (s[k + 3] === 0) continue;
            color[0] = s[k]; color[1] = s[k + 1]; color[2] = s[k + 2];
            color[3] = s[k + 3] * opacity;
            this.put(p % n, (p / n) | 0, color);
        }
    }
}

export const polar = (angle, radius) => [Math.cos(angle) * radius, Math.sin(angle) * radius];
export const rotate = (x, y, angle) => [x * Math.cos(angle) - y * Math.sin(angle), x * Math.sin(angle) + y * Math.cos(angle)];

// Union of circles walking along a centreline: smooth teardrop / flame bodies.
export const chainBody = (points) => (x, y, grow = 0, shiftY = 0) => {
    for (const [cx, cy, r] of points) {
        if (Math.hypot(x - cx, y - cy - shiftY) <= r + grow) return true;
    }
    return false;
};

// -----------------------------------------------------------------------------
// Sprite painters. `s` = { g, T, R, a, f, dir, rng, recipe, glow }.
// A painter draws into s.g and may set s.glow = [colour, gain].
// -----------------------------------------------------------------------------

// --- Orbs --------------------------------------------------------------------
const paintBubble = (s) => {
    const { g, T, R, a } = s;
    const pale = mix(T[1], WHITE, 0.3);
    const lighter = mix(T[1], WHITE, 0.55);
    const shade = mix(T[1], T[2], 0.42);
    const rim = mix(T[1], WHITE, 0.72);
    const p1 = [Math.cos(a + 0.8) * R * 0.34, Math.sin(a + 0.8) * R * 0.3];
    const p2 = [Math.cos(-a + 3.2) * R * 0.42, Math.sin(-a + 3.2) * R * 0.4];
    g.paintBox(0, 0, R + 1, R + 1, (x, y) => {
        const d = Math.hypot(x, y);
        if (d > R) return null;
        if (d > R - 1.1) return Math.cos(Math.atan2(y, x) - (a + 2.4)) > -0.2 ? rim : lighter;
        if (Math.hypot(x - p1[0], y - p1[1]) < R * 0.42) return shade;
        if (Math.hypot(x - p2[0], y - p2[1]) < R * 0.3) return lighter;
        return pale;
    });
    const hl = polar(a + 2.4, R * 0.6);
    g.disc(hl[0], hl[1], 2.2, WHITE);
    g.disc(hl[0] + 1, hl[1] + 1, 1.2, rim);
    const hl2 = polar(a * -1 + 0.7, R * 0.74);
    g.disc(hl2[0], hl2[1], 1.3, lighter);
    for (let k = 0; k < 3; k += 1) {
        const p = polar(a * (k % 2 ? -1 : 1) + k * 2.1 + 0.4, R * (1.3 + 0.07 * k));
        if (k === 1) g.diamond(p[0], p[1], WHITE, 1);
        else g.hollow(p[0], p[1], mix(T[1], WHITE, 0.55 + 0.2 * k));
    }
    const tiny = polar(-a * 2 + 1.1, R * 1.52);
    g.dot(tiny[0], tiny[1], WHITE);
    g.dot(-tiny[0] * 0.8, -tiny[1] * 0.7, rim);
    const p3 = polar(a + 4.5, R * 1.12);
    g.disc(p3[0], p3[1], 1.4, lighter);
    s.glow = [T[1], 1.9];
};

const paintVoid = (s) => {
    const { g, T, R, a } = s;
    const outer = mix(T[2], T[3], 0.3);
    const rim = mix(T[0], T[1], 0.45);
    const ringOn = Math.cos(a * 2) > 0;
    g.paintBox(0, 0, R + 1, R + 1, (x, y) => {
        const d = Math.hypot(x, y);
        if (d > R) return null;
        if (d <= R * 0.56) return T[4];
        return d > R - 1.2 ? mix(outer, T[2], 0.5) : outer;
    });
    if (ringOn) g.ringOutline(0, 0, R * 0.56, R * 0.56, rim, 1.2);
    else {
        g.ringOutline(0, 0, R * 0.3, R * 0.3, T[1], 1.2);
        g.disc(0, 0, R * 0.13, mix(T[4], T[3], 0.4));
    }
    const hand = polar(a * s.dir, R * 0.4);
    g.line(0, 0, hand[0], hand[1], T[1]);
    g.dot(0, 0, T[0]);
    const orbs = [[a + 0.5, 1.12, 2.4], [-a + 2.7, 1.28, 1.7], [a * 2 + 4.1, 1.4, 1.2]];
    for (const [angle, dist, r] of orbs) {
        const p = polar(angle, R * dist);
        g.disc(p[0], p[1], r, T[1]);
    }
    const tick = polar(a * -1 + 1.57, R * 1.02);
    g.rect(tick[0] - 0.5, tick[1] - 1, 1, 3, T[1]);
    s.glow = [T[2], 2.3];
};

const paintPlasma = (s) => {
    const { g, T, R, a } = s;
    const body = T[1];
    const mid = mix(T[1], T[2], 0.35);
    const core = mix(T[1], T[2], 0.18);
    const streak = mix(T[1], WHITE, 0.3);
    for (let k = -4; k <= 4; k += 1) {
        const len = R * (0.18 + 0.4 * (0.5 + 0.5 * Math.sin(a * 2 + k * 1.9)));
        const y = k * 2.3;
        const half = Math.sqrt(Math.max(0, R * R - y * y));
        for (const side of [-1, 1]) {
            g.rect(side === -1 ? -half - len : half - 1, y, Math.round(len + 1), 1, k % 2 ? streak : mid);
        }
    }
    g.paintBox(0, 0, R + 1, R + 1, (x, y) => {
        const d = Math.hypot(x, y);
        if (d > R) return null;
        if (d <= R * 0.34) return core;
        if (d <= R * 0.66) return mid;
        return d > R - 1.3 ? mix(body, T[2], 0.2) : body;
    });
    if (Math.cos(a * 2) > -0.2) {
        const bolt = (x) => Math.round(Math.sin(x * 0.45 + a * 2) * 2.2 + Math.sin(x * 0.95 - a * 3) * 1.1 - R * 0.12);
        for (let x = -R * 1.28; x <= R * 1.28; x += 0.7) g.dot(x, bolt(x), WHITE);
        g.ringOutline(0, -R * 0.36, R * 1.4, 3.2, mix(WHITE, T[1], 0.2), 1);
    }
    if (Math.sin(a * 2) > 0.55) {
        for (let x = -R * 0.6; x <= R * 0.6; x += 0.7) g.dot(x, R * 0.92 + Math.round(Math.sin(x * 0.8 - a * 2)), WHITE);
    }
    s.glow = [T[1], 2.1];
};

const paintWave = (s) => {
    const { g, T, R, a } = s;
    const rx = R * 1.3;
    const ry = R * 0.9;
    const foam = mix(T[0], T[1], 0.35);
    const swirl = [R * 0.32 + Math.sin(a) * 2, R * 0.06 + Math.cos(a) * 1.2];
    g.paintBox(0, 0, rx + 1, ry + 1, (x, y) => {
        if ((Math.abs(x) / rx) ** 1.7 + (Math.abs(y) / ry) ** 1.7 > 1) return null;
        if ((((x - swirl[0]) / (R * 0.5)) ** 2 + ((y - swirl[1]) / (R * 0.27)) ** 2) <= 1) {
            return (((x - swirl[0]) / (R * 0.22)) ** 2 + ((y - swirl[1]) / (R * 0.1)) ** 2) <= 1 ? T[4] : T[3];
        }
        const band = y / ry + 0.22 * Math.sin(x * 0.3 + a);
        if (band < -0.58) return foam;
        if (band < -0.22) return T[1];
        if (band < 0.22) return T[2];
        return band > 0.72 ? mix(T[3], T[4], 0.4) : T[3];
    });
    g.paintBox(0, 0, rx + 1, ry + 1, (x, y) => {
        if ((Math.abs(x) / rx) ** 1.7 + (Math.abs(y) / ry) ** 1.7 > 1) return null;
        const crest = -R * 0.12 + 2.4 * Math.sin(x * 0.42 - a);
        if (Math.abs(y - crest) <= 0.85) return WHITE;
        if (Math.abs(y - crest - 2.2) <= 0.5 && Math.sin(x * 0.8 + a) > 0) return mix(T[0], WHITE, 0.5);
        return null;
    });
    for (let k = 0; k < 6; k += 1) {
        const lift = 0.5 + 0.5 * Math.sin(a * 2 + k * 2.1);
        if (lift > 0.3) g.dot(-R * 1.1 + k * R * 0.44 + Math.sin(a + k) * 1.2, -ry * (0.92 + 0.3 * lift), k % 2 ? WHITE : T[0]);
    }
    s.glow = [T[2], 2.2];
};

const paintFrost = (s) => {
    const { g, T, R, a } = s;
    const base = mix(T[1], T[2], 0.3);
    const light = mix(T[1], T[0], 0.3);
    g.paintBox(0, 0, R + 1, R + 1, (x, y) => {
        const d = Math.hypot(x, y);
        if (d > R) return null;
        return d <= R * 0.78 ? light : base;
    });
    const wobble = Math.sin(a) * 0.08;
    for (let k = 0; k < 6; k += 1) {
        const dir = k * TAU / 6 + wobble;
        const tip = polar(dir, R * 0.98);
        g.line(0, 0, tip[0], tip[1], T[0]);
        for (const at of [0.48, 0.76]) {
            const root = polar(dir, R * at);
            for (const side of [-1, 1]) {
                const branch = polar(dir + side * 0.95, R * (at < 0.6 ? 0.3 : 0.22));
                g.line(root[0], root[1], root[0] + branch[0], root[1] + branch[1], T[0]);
            }
        }
    }
    for (let k = 0; k < 12; k += 1) {
        const dir = k * TAU / 12 + wobble + (k % 2 ? 0.13 : 0);
        const len = 1.2 + 2.4 * (0.5 + 0.5 * Math.sin(a * 2 + k * 1.3)) * (k % 2 ? 0.7 : 1);
        const from = polar(dir, R * 1.0);
        const to = polar(dir, R * 1.0 + len);
        g.line(from[0], from[1], to[0], to[1], T[0]);
    }
    g.disc(0, 0, 1.4, WHITE);
    const cloud = [Math.cos(a + 0.9) * R * 0.5, -R * 0.62 + Math.sin(a) * 1.2];
    g.disc(cloud[0] + R * 0.25, cloud[1], R * 0.42, alpha(mix(T[2], [200, 215, 225], 0.5), 0.72));
    g.disc(cloud[0] + R * 0.1, cloud[1] + 1, R * 0.28, alpha(mix(T[1], [210, 225, 235], 0.4), 0.55));
    s.glow = [T[1], 1.8];
};

const paintMagma = (s) => {
    const { g, T, R, a, rng } = s;
    const rock = mix(T[4], [108, 94, 124], 0.62);
    const rockHi = mix(rock, [160, 148, 176], 0.28);
    const rockDark = mix(rock, [18, 8, 28], 0.4);
    const seeds = [];
    for (let k = 0; k < 7; k += 1) {
        const angle = rng() * TAU;
        const dist = Math.sqrt(rng()) * R * 0.85;
        const px = rng() * TAU;
        const py = rng() * TAU;
        seeds.push([Math.cos(angle) * dist + Math.cos(a + px) * R * 0.1, Math.sin(angle) * dist + Math.sin(a + py) * R * 0.1]);
    }
    g.paintBox(0, 0, R + 1, R + 1, (x, y) => {
        const d = Math.hypot(x, y);
        if (d > R) return null;
        let d1 = 99;
        let d2 = 99;
        for (const [sx, sy] of seeds) {
            const dist = Math.hypot(x - sx, y - sy);
            if (dist < d1) { d2 = d1; d1 = dist; } else if (dist < d2) d2 = dist;
        }
        const edge = d2 - d1;
        if (d > R - 1.25) return Math.sin(Math.atan2(y, x) * 3 + a) > 0.2 ? T[2] : T[3];
        if (edge < 0.5) return mix(T[0], T[1], 0.5);
        if (edge < 0.95) return T[1];
        if (edge < 1.35) return T[2];
        if (d > R - 2.6) return rockDark;
        return x + y < -R * 0.35 ? rockHi : rock;
    });
    for (let k = 0; k < 2; k += 1) {
        const p = polar(a * (k ? -1 : 1) + k * 3.3 + 2.4, R * (0.5 + 0.12 * k));
        g.disc(p[0], p[1], 2.3 - k * 0.6, mix(T[0], WHITE, 0.45));
        g.disc(p[0], p[1], 1.2, WHITE);
    }
    for (let k = 0; k < 3; k += 1) {
        const u = frac(s.f + k / 3);
        const x = (k - 1) * R * 0.55 + Math.sin(u * TAU + k) * 1.4;
        g.rect(x, -R - 2 - u * 7, 1, k === 1 ? 2 : 1, u < 0.8 ? T[1] : T[2]);
    }
    s.glow = [T[3], 2.4];
};

const paintFireball = (s) => {
    const { g, T, R, a } = s;
    const lift = 0.5 - 0.5 * Math.cos(a);
    const tailAngle = Math.PI + lift * Math.PI * 0.5;
    const amp = 0.5 + 0.4 * lift;
    const radius = (theta, scale, tail) => R * scale * (0.84 + 0.1 * Math.cos(theta - tailAngle))
        + R * amp * tail * Math.exp(-((angDist(theta, tailAngle) / (0.34 + 0.1 * lift)) ** 2));
    const hot = Math.cos(a * 2) > 0;
    const coreColor = hot ? mix(T[2], T[1], 0.1) : mix(T[3], T[4], 0.15);
    const offset = polar(tailAngle + Math.PI, R * 0.14);
    g.paintBox(0, 0, R * 2, R * 2, (x, y) => {
        const d = Math.hypot(x, y);
        const th = Math.atan2(y, x);
        if (d > radius(th, 1, 1)) return null;
        const dm = Math.hypot(x - offset[0] * 0.5, y - offset[1] * 0.5);
        if (Math.hypot(x - offset[0], y - offset[1]) <= R * 0.4) return coreColor;
        if (dm <= radius(th, 0.78, 0.45) * 0.85) return mix(T[2], T[3], 0.1);
        return T[1];
    });
    for (let k = 0; k < 2; k += 1) {
        const u = frac(s.f + k / 2);
        const tip = polar(tailAngle, R * (1.2 + amp * 0.7) + u * 3);
        if (u < 0.85) g.dot(tip[0] + (k ? 2 : -1), tip[1] - u * 4, mix(T[1], T[0], 0.4));
    }
    s.glow = [T[3], 2.6];
};

const paintPulse = (s) => {
    const { g, T, R, a } = s;
    const c = Math.cos(a);
    const bar = mix(T[2], T[1], 0.45);
    const lengthK = 0.25 + 0.75 * (0.5 - 0.5 * Math.cos(a * 2 + 1));
    if (c > 0.55) {
        g.disc(0, 0, R * 0.95, mix(T[0], T[1], 0.38));
    } else {
        const outer = mix(T[2], T[3], 0.25);
        g.paintBox(0, 0, R + 1, R + 1, (x, y) => {
            const d = Math.hypot(x, y);
            if (d > R) return null;
            return d > R - 2 ? mix(outer, T[3], 0.35) : outer;
        });
        const rx = R * (0.22 + 0.5 * (0.5 - 0.5 * c));
        g.ellipse(0, 0, rx, R * 0.74, c < 0 ? mix(T[0], T[1], 0.35) : T[1]);
        g.ringOutline(0, 0, R * 0.58, R * 0.68, bar, 1);
    }
    for (const side of [-1, 1]) {
        for (let k = 0; k < 3; k += 1) {
            const half = R * (0.35 + 0.55 * lengthK) * (1 - k * 0.2);
            g.rect(-half, side * (R * 1.14 + k * 2.4) - (side > 0 ? 0 : 0), Math.round(half * 2), 1, k === 0 ? bar : mix(bar, T[3], 0.35));
        }
        g.rect(-2, side * (R * 1.14 + 8) - 0.5, 4, 1, T[1]);
    }
    if (Math.sin(a * 2) > 0.6) g.rect(-R * 1.35, -0.5, Math.round(R * 2.7), 1, T[0]);
    s.glow = [T[2], 2.2];
};

const paintBlob = (s) => {
    const { g, T, R, a } = s;
    const light = mix(T[0], T[1], 0.5);
    const mid = T[1];
    const shade = mix(T[1], T[2], 0.4);
    const tipAngle = -1.15 + Math.sin(a) * 0.25;
    const radius = (th) => R * (0.88 + 0.07 * Math.sin(2 * th + a) + 0.05 * Math.sin(3 * th - a + 1))
        + R * 0.5 * Math.exp(-((angDist(th, tipAngle) / 0.3) ** 2)) * (0.65 + 0.35 * Math.sin(a + 1));
    const eye = [-R * 0.08, R * 0.1];
    g.paintBox(0, 0, R * 1.6, R * 1.6, (x, y) => {
        const th = Math.atan2(y, x);
        const d = Math.hypot(x, y);
        const r = radius(th);
        if (d > r) return null;
        if (d > r - 1.2 && angDist(th, a + 2.5) < 1.5) return mix(T[0], WHITE, 0.6);
        const ed = Math.hypot(x - eye[0], y - eye[1]);
        if (ed < R * 0.5) {
            if (ed > R * 0.36 && x + y < 0) return mix(T[0], WHITE, 0.5);
            return shade;
        }
        return (x - y > R * 0.5) ? mid : light;
    });
    const drops = [[tipAngle, 1.35 + 0.18 * Math.sin(a), 1.9], [0.35, 1.18 + 0.1 * Math.cos(a), 2.3], [2.4, 1.1, 1.5], [1.5, 1.28, 1]];
    for (const [angle, dist, r] of drops) {
        const p = polar(angle + Math.sin(a + angle) * 0.1, R * dist);
        g.disc(p[0], p[1], r, light);
    }
    const dust = polar(a * -1 + 3.9, R * 1.5);
    g.dot(dust[0], dust[1], mid);
    g.dot(-dust[0] * 0.6, dust[1] * 0.4, light);
    s.glow = [T[1], 1.9];
};

const paintSun = (s) => {
    const { g, T, R, a } = s;
    const amber = mix(T[1], T[3], 0.38);
    const hi = mix(T[0], T[1], 0.4);
    const inner = [Math.cos(a + 2) * R * 0.18, Math.sin(a + 2) * R * 0.14 - R * 0.08];
    g.paintBox(0, 0, R + 1, R + 1, (x, y) => {
        const d = Math.hypot(x, y);
        if (d > R) return null;
        if (d > R - 1.5) return amber;
        if (Math.hypot(x - inner[0], y - inner[1]) < R * 0.55) return hi;
        return y > R * 0.15 && d > R * 0.5 ? mix(T[1], T[2], 0.5) : T[1];
    });
    const sparks = [[-R * 1.45, -R * 0.95], [-R * 1.35, R * 0.7], [R * 0.3, -R * 1.5], [R * 0.4, R * 1.5], [R * 1.4, R * 0.5]];
    sparks.forEach(([x, y], k) => {
        const on = Math.sin(a + k * 1.7) > -0.2;
        if (on) g.diamond(x, y, k % 2 ? T[1] : mix(T[1], T[2], 0.3), k % 3 === 0 ? 2 : 1);
        else g.dot(x, y, T[1]);
    });
    const idx = Math.floor(s.f * 8);
    const dir = idx * Math.PI / 4 + Math.PI / 8;
    const from = polar(dir, R * 1.05);
    const to = polar(dir, R * 1.75);
    g.line(from[0], from[1], to[0], to[1], T[1]);
    s.glow = [T[1], 2.1];
};

const paintCandy = (s) => {
    const { g, T, R, a } = s;
    const base = T[1];
    const lightBand = mix(T[0], T[1], 0.3);
    const patch = mix(T[2], T[1], 0.3);
    const patchC = [Math.cos(a) * R * 0.3, Math.sin(a) * R * 0.22 + R * 0.12];
    const angle = 0.62;
    g.paintBox(0, 0, R + 1, R + 1, (x, y) => {
        const d = Math.hypot(x, y);
        if (d > R) return null;
        if (d > R - 1.2) return mix(T[1], T[0], 0.45);
        if (Math.hypot(x - patchC[0], y - patchC[1]) < R * 0.4) return patch;
        const u = x * Math.cos(angle) + y * Math.sin(angle);
        if (Math.abs(u - R * 0.42 * Math.sin(a)) < 1.7) return lightBand;
        if (Math.abs(u + R * 0.5 + R * 0.2 * Math.cos(a)) < 0.9) return T[0];
        return base;
    });
    const glint = Math.sin(a);
    const ear = 1 + (glint > 0 ? 1 : 0);
    g.diamond(-R * 0.82, -R * 0.86, WHITE, ear);
    g.diamond(R * 0.82, -R * 0.86, mix(WHITE, T[0], 0.3), 1 + (glint > 0 ? 0 : 1));
    if (glint < 0.2) {
        g.line(-R * 0.35, -R * 0.35, R * 0.35, R * 0.35, WHITE);
        g.line(-R * 0.35, -R * 0.25, R * 0.25, R * 0.35, T[0]);
        g.diamond(R * 0.7, R * 0.86, WHITE, 1);
    }
    s.glow = [T[1], 2];
};

// --- Forms (non-orb silhouettes) -----------------------------------------------
const paintFlame = (s) => {
    const { g, T, R, a } = s;
    const circles = (scale, lift) => {
        const list = [];
        for (let i = 0; i <= 10; i += 1) {
            const t = i / 10;
            const sway = Math.sin(a + t * 2.4) * R * 0.34 * t ** 1.2;
            list.push([sway, R * 0.7 - t * R * 2.15 + lift, R * 0.95 * scale * (1 - t) ** 0.78 + 0.5]);
        }
        return list;
    };
    const outer = chainBody(circles(1, 0));
    const mid = chainBody(circles(0.66, R * 0.14));
    const inner = chainBody(circles(0.34, R * 0.3));
    g.ellipse(0, R * 0.92, R * 0.95, 1.8, alpha(T[3], 0.55));
    g.paint((x, y) => {
        if (!outer(x, y)) return null;
        if (inner(x, y)) return T[0];
        if (mid(x, y)) return T[1];
        return y > R * 0.5 ? T[3] : T[2];
    });
    for (const side of [-1, 1]) {
        const base = chainBody([[side * R * 0.85, R * 0.1, 1.3], [side * (R * 0.9 + Math.sin(a + side) * 1.5), -R * 0.25 - Math.cos(a * 2 + side) * 2, 1.9], [side * (R * 0.78 + Math.sin(a + side) * 2), -R * 0.7 - Math.cos(a * 2) * 2, 1.1]]);
        g.paint((x, y) => (base(x, y) ? T[2] : null));
    }
    for (let k = 0; k < 4; k += 1) {
        const u = frac(s.f + k / 4);
        g.dot((k - 1.5) * R * 0.35 + Math.sin(u * TAU + k) * 1.5, -R * 1.2 - u * 6, u < 0.7 ? T[1] : T[2]);
    }
    s.glow = [T[2], 2.1];
};

export const distToSegment = (x, y, [ax, ay], [bx, by]) => {
    const dx = bx - ax;
    const dy = by - ay;
    const t = clamp(((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1), 0, 1);
    return Math.hypot(x - (ax + dx * t), y - (ay + dy * t));
};

const paintBolt = (s) => {
    const { g, T, R, a } = s;
    const base = [[0.4, -1.75], [-0.38, -0.8], [0.3, -0.5], [-0.46, 0.55], [0.1, 0.4], [-0.3, 1.75]];
    const pts = base.map(([x, y], i) => [
        (x + Math.sin(a + i * 1.7) * 0.05) * R * 1.2,
        (y + Math.cos(a * 2 + i) * 0.03) * R * 0.84
    ]);
    const branches = [
        [pts[1], [-R * 0.95, -R * 0.15]],
        [pts[3], [R * 0.85, R * 0.95]],
        [pts[2], [R * 0.7, -R * 0.2]]
    ];
    const flash = Math.cos(a * 2) > 0.5 ? 0.8 : 0;
    const k = R / 11;
    g.paint((x, y) => {
        let d = 99;
        for (let i = 0; i < pts.length - 1; i += 1) d = Math.min(d, distToSegment(x, y, pts[i], pts[i + 1]));
        let d2 = 99;
        for (const [from, to] of branches) d2 = Math.min(d2, distToSegment(x, y, from, to) * 1.8);
        const dist = Math.min(d, d2) / k;
        if (dist <= 0.8 + flash * 0.5) return WHITE;
        if (dist <= 1.5 + flash) return T[0];
        if (dist <= 2.4 + flash) return T[1];
        if (dist <= 3.3 + flash) return T[2];
        return null;
    });
    for (let i = 0; i < 6; i += 1) {
        if (Math.sin(a * 2 + i * 2.3) > 0) {
            const p = polar(i * 1.05 + a, R * (1.1 + 0.25 * (i % 2)));
            g.dot(p[0], p[1], i % 2 ? T[0] : T[1]);
        }
    }
    s.glow = [T[1], 2.4];
};

const paintCrescent = (s) => {
    const { g, T, R, a } = s;
    const Rc = R * 1.22;
    const rot = a * s.dir;
    const cut = Rc * 0.8;
    const offset = Rc * 0.42;
    g.paintBox(0, 0, Rc + 2, Rc + 2, (x0, y0) => {
        const [x, y] = rotate(x0, y0, -rot);
        const d1 = Math.hypot(x, y);
        const d2 = Math.hypot(x - offset, y);
        if (d1 > Rc || d2 <= cut) return null;
        if (d1 > Rc - 1.4) return T[0];
        if (d2 < cut + 2.4) return T[2];
        return d2 < cut + 5 ? T[1] : mix(T[1], T[0], 0.18);
    });
    const arcBehind = rot + Math.PI;
    g.paintBox(0, 0, Rc + 3, Rc + 3, (x, y) => {
        const d = Math.hypot(x, y);
        if (Math.abs(d - Rc * 1.1) > 0.7) return null;
        const diff = angDist(Math.atan2(y, x), arcBehind + 0.5 * s.dir);
        return diff < 0.85 ? alpha(T[2], 0.75 - diff * 0.6) : null;
    });
    for (const sign of [-1, 1]) {
        const tip = rotate(Rc * 0.66, sign * Rc * 0.74, rot);
        g.dot(tip[0], tip[1], WHITE);
    }
    const star = rotate(Rc * 0.28, 0, rot);
    if (Math.sin(a * 2) > -0.3) g.cross(star[0], star[1], T[0], 2 + (Math.sin(a * 2) > 0.5 ? 1 : 0));
    g.dot(star[0], star[1], WHITE);
    s.glow = [T[1], 2];
};

const paintGem = (s) => {
    const { g, T, R, a } = s;
    const Rg = R * 1.12;
    const tone = [T[3], T[2], T[1], T[0]];
    const hex = (x, y, radius) => {
        const sector = Math.floor((((Math.atan2(y, x) + Math.PI / 2) % TAU + TAU) % TAU) / (Math.PI / 3));
        const mid = -Math.PI / 2 + sector * Math.PI / 3 + Math.PI / 6;
        const proj = x * Math.cos(mid) + y * Math.sin(mid);
        return { sector, mid, proj, inside: proj <= radius * 0.866 };
    };
    g.paintBox(0, 0, Rg + 1, Rg + 1, (x, y) => {
        const h = hex(x, y, Rg);
        if (!h.inside) return null;
        const light = 0.5 + 0.5 * Math.cos(h.mid - (a * s.dir - 2.2));
        let idx = Math.min(3, Math.floor(light * 3.99));
        const inner = hex(x, y, Rg * 0.5);
        if (inner.inside) idx = Math.min(3, idx + 1);
        const color = tone[idx];
        if (h.proj > Rg * 0.866 - 1.1) return mix(color, WHITE, 0.4);
        if (inner.inside && inner.proj > Rg * 0.5 * 0.866 - 0.9) return mix(color, T[4], 0.25);
        return color;
    });
    const glint = Math.sin(a * 2);
    g.cross(-R * 0.55, -R * 0.6, WHITE, glint > 0.4 ? 3 : glint > -0.3 ? 2 : 1);
    g.dot(R * 0.5, R * 0.45, mix(T[0], WHITE, 0.5));
    for (let k = 0; k < 4; k += 1) {
        if (Math.sin(a + k * 1.6) > 0.3) {
            const p = polar(k * 1.57 + 0.8 - a, R * (1.45 + 0.1 * k % 2));
            g.diamond(p[0], p[1], k % 2 ? T[0] : T[1], 1);
        }
    }
    s.glow = [T[1], 1.9];
};

const paintRing = (s) => {
    const { g, T, R, a } = s;
    const outer = R * 1.22;
    const inner = R * (0.62 + 0.07 * Math.sin(a));
    g.disc(0, 0, inner - 1.5, alpha(T[2], 0.22));
    g.paintBox(0, 0, outer + 1, outer + 1, (x, y) => {
        const d = Math.hypot(x, y);
        if (d > outer || d < inner) return null;
        const u = (d - inner) / (outer - inner);
        const seg = Math.floor(frac((Math.atan2(y, x) + a * s.dir) / TAU) * 16);
        if (u < 0.2) return T[0];
        if (u > 0.78) return u > 0.92 ? T[4] : T[3];
        if (u > 0.3 && u < 0.62 && seg % 2) return T[0];
        return u < 0.5 ? T[1] : T[2];
    });
    for (let k = 0; k < 4; k += 1) {
        const p = polar(k * Math.PI / 2 + a * s.dir * -1 + 0.4, outer + 4);
        g.diamond(p[0], p[1], k % 2 ? T[1] : T[0], k % 2 ? 1 : 2);
    }
    g.cross(0, 0, T[1], 1 + (Math.sin(a * 2) > 0 ? 1 : 0));
    g.dot(0, 0, WHITE);
    s.glow = [T[2], 2];
};

const paintStar = (s) => {
    const { g, T, R, a } = s;
    const points = clamp(Math.round(s.recipe.symmetry || 6) , 4, 8);
    const rot = a * s.dir - Math.PI / 2;
    const radius = (th, scale) => R * 1.35 * scale * (0.3 + 0.7 * Math.abs(Math.cos(points * (th - rot) / 2)) ** 2.4);
    g.paintBox(0, 0, R * 1.5, R * 1.5, (x, y) => {
        const d = Math.hypot(x, y);
        const th = Math.atan2(y, x);
        if (d > radius(th, 1) * (1 + 0.04 * Math.sin(a * 2))) return null;
        if (d <= radius(th, 0.42) || d < 2) return T[0];
        if (d <= radius(th, 0.74)) return T[1];
        return d > radius(th, 1) - 1.2 ? T[3] : T[2];
    });
    g.disc(0, 0, 2, WHITE);
    for (let k = 0; k < 4; k += 1) {
        if (Math.sin(a * 2 + k * 1.6) > 0.1) {
            const p = polar(k * 1.57 + 0.78 - a * s.dir * 0.5, R * (1.5 + 0.1 * (k % 2)));
            g.cross(p[0], p[1], k % 2 ? T[0] : T[1], 1);
        }
    }
    s.glow = [T[1], 2.1];
};

const paintShield = (s) => {
    const { g, T, R, a } = s;
    const Rh = R * 1.2 * (1 + 0.04 * Math.sin(a));
    const apothem = Rh * 0.866;
    const hexd = (x, y) => Math.max(Math.abs(y), 0.866 * Math.abs(x) + 0.5 * Math.abs(y));
    const light = [T[0], T[1], T[2], T[3]];
    g.paintBox(0, 0, Rh + 1, Rh + 1, (x, y) => {
        const d = hexd(x, y);
        if (d > apothem) return null;
        if (d > apothem - 2.3) {
            const l = Math.cos(Math.atan2(y, x) + 2.3);
            return l > 0.5 ? light[0] : l > 0 ? light[1] : l > -0.5 ? light[2] : light[3];
        }
        const d2 = hexd(x, y);
        if (d2 < apothem * 0.58 && d2 > apothem * 0.58 - 1) return alpha(T[1], 0.85);
        const sweep = Math.abs((x - y * 0.5) - Rh * 1.5 * Math.sin(a));
        if (sweep < 2.2) return alpha(WHITE, 0.45);
        return alpha(T[2], 0.3);
    });
    for (let k = 0; k < 6; k += 1) {
        const p = polar(k * TAU / 6, Rh);
        g.disc(p[0], p[1], 1.4, T[0]);
    }
    g.disc(0, 0, 1.6, alpha(T[0], 0.9));
    s.glow = [T[1], 1.7];
};

const paintBloom = (s) => {
    const { g, T, R, a } = s;
    const petals = clamp(Math.round(s.recipe.symmetry || 6), 5, 8);
    const rot = a * s.dir * 0.5 * 2;
    const petalR = (th) => R * 1.38 * (Math.abs(Math.cos(petals * (th - rot) / 2)) ** 0.62) * (1 + 0.05 * Math.sin(a * 2));
    g.paintBox(0, 0, R * 1.5, R * 1.5, (x, y) => {
        const d = Math.hypot(x, y);
        const th = Math.atan2(y, x);
        const pr = petalR(th);
        if (d > Math.max(pr, R * 0.28)) return null;
        if (d < R * 0.24) return d < R * 0.12 ? WHITE : T[0];
        const u = d / pr;
        const centre = Math.abs(Math.sin(petals * (th - rot) / 2)) < 0.14 && d > R * 0.3 && u < 0.86;
        if (u > 0.93) return T[3];
        if (centre) return mix(T[2], T[3], 0.4);
        if (u < 0.42) return T[0];
        if (u < 0.7) return T[1];
        return T[2];
    });
    for (let k = 0; k < petals; k += 1) {
        const p = polar(rot + k * TAU / petals + TAU / (petals * 2), R * 0.34);
        g.dot(p[0], p[1], mix(T[1], T[2], 0.5));
    }
    s.glow = [T[2], 1.9];
};

const paintTornado = (s) => {
    const { g, T, R, a } = s;
    const top = -R * 1.5;
    const bottom = R * 1.3;
    const shift = frac(s.f) * 3 * s.dir;
    g.paintBox(0, 0, R * 1.5, R * 1.6, (x, y) => {
        if (y < top || y > bottom) return null;
        const t = (y - top) / (bottom - top);
        const half = R * (0.22 + 0.95 * (1 - t) ** 1.1) + 0.8;
        const off = Math.sin(y * 0.42 + a) * R * 0.16 * (1 - t * 0.5);
        const dx = x - off;
        if (Math.abs(dx) > half) return null;
        const stripe = ((Math.floor(y / 2.5 - shift * 1.0 + 40) % 3) + 3) % 3;
        if (Math.abs(dx) > half - 1.4) return stripe === 0 ? T[1] : T[3];
        return [T[0], T[1], T[2]][stripe];
    });
    for (let k = 0; k < 5; k += 1) {
        const ang = a * (k % 2 ? 1 : -1) + k * 1.4;
        const x = Math.cos(ang) * R * (1.15 + 0.1 * (k % 3));
        const y = -R * 1.1 + k * R * 0.45 + Math.sin(ang) * 2;
        g.rect(x, y, 2, 1, k % 2 ? T[1] : T[2]);
    }
    s.glow = [T[2], 1.5];
};

const paintSlash = (s) => {
    const { g, T, R, a } = s;
    const slashes = [-1, 0, 1];
    const curve = (t, offset) => {
        const x = (-1.35 + 2.7 * t) * R + offset * 0.72;
        const y = (-1.3 + 2.6 * t) * R * 0.92 - Math.sin(t * Math.PI) * R * 0.45 - offset * 0.72;
        return [x, y];
    };
    slashes.forEach((slot, index) => {
        const offset = slot * R * 0.5;
        const progress = frac(s.f + index * 0.17);
        const head = progress * 1.55;
        const tail = head - 0.75;
        for (let t = 0; t <= 1; t += 0.02) {
            const [x, y] = curve(t, offset);
            g.dot(x, y, alpha(T[2], 0.2));
        }
        const stamp = (scale, color) => {
            for (let t = Math.max(0, tail); t <= Math.min(1, head); t += 0.012) {
                const [x, y] = curve(t, offset);
                const fade = (t - tail) / 0.75;
                const w = (R * 0.2 * Math.sin(t * Math.PI) ** 0.7 + 0.5) * scale * (0.45 + 0.55 * fade);
                g.disc(x, y, w, color);
            }
        };
        stamp(1, T[2]);
        stamp(0.66, T[1]);
        stamp(0.3, T[0]);
        if (head > 0 && head < 1.05) {
            const [x, y] = curve(clamp(head, 0, 1), offset);
            g.cross(x, y, WHITE, 1);
        }
    });
    s.glow = [T[1], 1.7];
};

const paintBlast = (s) => {
    const { g, T, R, a, rng } = s;
    const spikes = 12;
    const lens = Array.from({ length: spikes }, () => 0.78 + rng() * 0.5);
    const rot = a * s.dir;
    const radius = (th, scale) => {
        const q = frac((th - rot) / TAU) * spikes;
        const idx = Math.floor(q) % spikes;
        const f = q - Math.floor(q);
        const peak = 1 - Math.abs(2 * f - 1);
        const len = lens[idx] * (1 + 0.16 * Math.sin(a * 2 + idx * 1.3));
        return R * scale * (0.5 + (len * 1.15 - 0.5) * peak ** 1.35);
    };
    g.paintBox(0, 0, R * 1.6, R * 1.6, (x, y) => {
        const d = Math.hypot(x, y);
        const th = Math.atan2(y, x);
        if (d > radius(th, 1)) return null;
        if (d <= R * 0.34) return T[0];
        if (d <= radius(th, 0.62)) return T[1];
        return d > radius(th, 1) - 1.3 ? T[3] : T[2];
    });
    g.ringOutline(0, 0, R * 0.34, R * 0.34, mix(T[0], WHITE, 0.5), 1);
    for (let k = 0; k < 6; k += 1) {
        const u = 0.5 + 0.5 * Math.sin(a * 2 + k);
        const p = polar(k * TAU / 6 + 0.3 + a * s.dir * 0.5, R * (1.4 + 0.15 * u));
        g.rect(p[0], p[1], 2, 2, k % 2 ? T[1] : T[2]);
    }
    s.glow = [T[2], 2.2];
};

const paintDrop = (s) => {
    const { g, T, R, a } = s;
    const bob = Math.sin(a) * 1.1;
    const points = [];
    for (let i = 0; i <= 9; i += 1) {
        const t = i / 9;
        points.push([Math.sin(a) * R * 0.05 * t, R * 0.5 - t * R * 2.0 + bob, R * 0.88 * (1 - t) ** 0.95 + 0.6]);
    }
    const body = chainBody(points);
    g.paint((x, y) => {
        if (!body(x, y)) return null;
        if (Math.hypot(x + R * 0.18, y - R * 0.3 - bob) < R * 0.74) return y < -R * 0.2 ? mix(T[1], T[0], 0.35) : T[1];
        return y > R * 0.55 ? mix(T[2], T[3], 0.35) : T[2];
    });
    g.rect(-R * 0.4, R * 0.1 + bob, 2, 4, WHITE);
    g.dot(-R * 0.35, R * 0.1 + bob - 2, WHITE);
    g.dot(-R * 0.1, -R * 0.05 + bob, mix(T[0], WHITE, 0.4));
    for (let k = 0; k < 3; k += 1) {
        const u = frac(s.f + k / 3);
        const rx = R * (0.4 + 1.15 * u);
        g.ringOutline(0, R * 1.05, rx, rx * 0.32, alpha(T[k % 2 ? 0 : 1], 1 - u * 0.85), 1);
    }
    s.glow = [T[1], 1.9];
};

const paintVortex = (s) => {
    const { g, T, R, a } = s;
    const arms = clamp(Math.round((s.recipe.symmetry || 6) / 2), 2, 4);
    const Rv = R * 1.3;
    g.paintBox(0, 0, Rv + 1, Rv + 1, (x, y) => {
        const d = Math.hypot(x, y);
        if (d > Rv) return null;
        if (d < 2.2) return T[4];
        const q = frac(arms * Math.atan2(y, x) / TAU + d * 0.1 * s.dir - s.dir * a / TAU);
        if (d > Rv - 1.3) return q < 0.5 ? T[3] : null;
        if (q < 0.2) return d > R ? T[1] : T[0];
        if (q < 0.5) return d > R ? T[2] : T[1];
        if (q < 0.68) return d > R * 0.7 ? T[3] : T[2];
        return alpha(T[4], 0.55);
    });
    g.disc(0, 0, 1.3, WHITE);
    s.glow = [T[2], 2];
};

// -----------------------------------------------------------------------------
// Registry.
// -----------------------------------------------------------------------------
export const SPRITE_MOTIF_GROUPS = [
    { label: 'Sprite orbs', motifs: {
        fxBubble: 'Bubble sprite', fxVoid: 'Void clock orb', fxPlasma: 'Plasma charge',
        fxWave: 'Wave tile', fxFrost: 'Frost crystal', fxMagma: 'Magma rock',
        fxFireball: 'Fireball', fxPulse: 'Sound pulse', fxBlob: 'Splash blob',
        fxSun: 'Sun orb', fxCandy: 'Candy orb'
    } },
    { label: 'Sprite forms', motifs: {
        fxFlame: 'Flame tongue', fxBolt: 'Lightning bolt', fxCrescent: 'Crescent blade',
        fxGem: 'Crystal gem', fxRing: 'Shock ring', fxStar: 'Star burst',
        fxShield: 'Hex shield', fxBloom: 'Bloom', fxTornado: 'Tornado',
        fxSlash: 'Claw slash', fxBlast: 'Spike blast', fxDrop: 'Water drop',
        fxVortex: 'Whirl vortex'
    } }
];

const SPRITE_PAINTERS = ({
    fxBubble: paintBubble, fxVoid: paintVoid, fxPlasma: paintPlasma, fxWave: paintWave,
    fxFrost: paintFrost, fxMagma: paintMagma, fxFireball: paintFireball, fxPulse: paintPulse,
    fxBlob: paintBlob, fxSun: paintSun, fxCandy: paintCandy,
    fxFlame: paintFlame, fxBolt: paintBolt, fxCrescent: paintCrescent, fxGem: paintGem,
    fxRing: paintRing, fxStar: paintStar, fxShield: paintShield, fxBloom: paintBloom,
    fxTornado: paintTornado, fxSlash: paintSlash, fxBlast: paintBlast, fxDrop: paintDrop,
    fxVortex: paintVortex
});

export const SPRITE_MOTIF_KEYS = Object.keys(SPRITE_PAINTERS);
export const isSpriteMotif = (motif) => Object.hasOwn(SPRITE_PAINTERS, motif);

// Lets additional painter modules (SpriteMore.js) add motifs to the registry.
export const registerSprites = (groups, painters) => {
    SPRITE_MOTIF_GROUPS.push(...groups);
    for (const [key, painter] of Object.entries(painters)) {
        SPRITE_PAINTERS[key] = painter;
        SPRITE_MOTIF_KEYS.push(key);
    }
};

export const getSpritePainter = (motif) => (Object.hasOwn(SPRITE_PAINTERS, motif) ? SPRITE_PAINTERS[motif] : paintBubble);

// Shared with the frame renderer (SpriteRender.js).
export { N as GRID_SIZE, ORIGIN as GRID_ORIGIN, BLOCK as GRID_BLOCK, tonesOf, randomFromSeed, hashString, luma, rgb };

