// More cel-shaded sprite painters (see SpriteArt.js for the renderer, the cell
// buffer API and the conventions). Each painter receives the shared state
// { g, T, R, a, f, dir, rng, recipe, glow } and only ever uses `a`/`f` through
// periodic functions with whole-number frequencies, so loops stay seamless.
import {
    TAU, WHITE, clamp, frac, angDist, mix, alpha, polar, rotate, chainBody, distToSegment, registerSprites
} from './SpriteArt.js?v=4';

const sq = (value) => value * value;

// --- Creatures & worlds ------------------------------------------------------------
const paintSlime = (s) => {
    const { g, T, R, a } = s;
    const squash = 1 + 0.07 * Math.sin(a * 2);
    const rx = R * 1.15 * squash;
    const top = R * 0.98 / squash;
    const bot = R * 0.56;
    const cy = R * 0.22;
    const body = (x, y) => {
        const yy = y - cy;
        return sq(x / rx) + sq(yy / (yy < 0 ? top : bot)) <= 1;
    };
    const light = mix(T[1], T[0], 0.35);
    g.ellipse(0, cy + bot + 1, rx * 0.95, 1.7, alpha(T[3], 0.45));
    g.paint((x, y) => {
        if (!body(x, y)) return null;
        if (!body(x - 1.3, y - 1.3)) return light;
        if (!body(x + 1.3, y + 1.3)) return T[3];
        return y - cy > bot * 0.3 ? T[2] : T[1];
    });
    g.ellipse(-rx * 0.42, cy - top * 0.55, 2.8, 1.7, WHITE);
    g.dot(-rx * 0.2, cy - top * 0.78, WHITE);
    const blink = frac(s.f) > 0.46 && frac(s.f) < 0.5;
    for (const side of [-1, 1]) {
        const ex = side * R * 0.34;
        const ey = cy - R * 0.08;
        if (blink) g.rect(ex - 1.5, ey, 3, 1, T[4]);
        else {
            g.disc(ex, ey, 1.9, T[4]);
            g.dot(ex - 0.7, ey - 0.8, WHITE);
        }
    }
    for (let k = 0; k < 3; k += 1) {
        const u = frac(s.f + k / 3);
        const bx = (k - 1) * R * 0.5 + Math.sin(u * TAU + k) * 1.1;
        const by = cy + bot * 0.7 - u * (top + bot) * 0.95;
        if (body(bx, by)) g.hollow(bx, by, alpha(light, 0.9));
    }
    const drip = frac(s.f);
    if (drip < 0.8) g.disc(R * 0.5, cy + bot + 1 + drip * R * 0.7, 1.6 * (1 - drip * 0.5), T[2]);
    s.glow = [T[1], 1.8];
};

const paintEye = (s) => {
    const { g, T, R, a } = s;
    const rx = R * 1.45;
    const blinkAt = frac(s.f);
    const closing = Math.max(0, 1 - Math.abs(blinkAt - 0.93) / 0.05);
    const ry = Math.max(0.9, R * 0.82 * (1 - 0.92 * closing));
    const almond = (x, y) => {
        const ax = Math.abs(x) / rx;
        return ax <= 1 && Math.abs(y) <= ry * Math.pow(1 - ax * ax, 0.7);
    };
    const iris = [Math.cos(a) * R * 0.3, Math.sin(a * 2) * R * 0.06];
    const sclera = mix(T[0], T[1], 0.2);
    g.paint((x, y) => {
        if (!almond(x, y)) return null;
        if (!almond(x * 0.93, y * 0.9) || Math.abs(y) > ry * Math.pow(Math.max(0, 1 - sq(Math.abs(x) / rx)), 0.7) - 1) return T[3];
        const d = Math.hypot(x - iris[0], y - iris[1]);
        if (d <= R * 0.2 && Math.abs(x - iris[0]) <= R * 0.13) return T[4];
        if (d <= R * 0.5) return d > R * 0.42 ? T[2] : T[1];
        return y > ry * 0.5 ? mix(sclera, T[1], 0.5) : sclera;
    });
    if (closing < 0.4) {
        g.rect(iris[0] - R * 0.32, iris[1] - R * 0.3, 2, 2, WHITE);
        g.dot(iris[0] + R * 0.18, iris[1] + R * 0.2, mix(T[0], WHITE, 0.5));
    }
    for (const side of [-1, 1]) {
        g.line(side * rx * 0.92, -1, side * (rx + 2.5), -3, T[3]);
        g.line(side * rx * 0.55, -ry * 0.85, side * (rx * 0.7), -ry - 2.4, T[3]);
    }
    s.glow = [T[2], 1.9];
};

const paintMoon = (s) => {
    const { g, T, R, a, rng } = s;
    const Rm = R * 1.06;
    const lit = mix(T[0], T[1], 0.3);
    const crater = mix(T[1], T[2], 0.45);
    const craters = Array.from({ length: 5 }, () => [(rng() - 0.5) * Rm * 1.1, (rng() - 0.5) * Rm * 1.1, 1.2 + rng() * 2.2]);
    const shadowX = R * (1.35 + 0.8 * Math.cos(a));
    g.paintBox(0, 0, Rm + 1, Rm + 1, (x, y) => {
        const d = Math.hypot(x, y);
        if (d > Rm) return null;
        let color = d > Rm - 1.2 ? mix(lit, WHITE, 0.4) : lit;
        for (const [cx, cy, cr] of craters) {
            const cd = Math.hypot(x - cx, y - cy);
            if (cd <= cr && d < Rm - 2) color = cd > cr - 1 && x < cx ? mix(lit, WHITE, 0.4) : crater;
        }
        if (Math.hypot(x - shadowX, y) < Rm * 1.02) return mix(color, T[4], 0.82);
        return color;
    });
    [[-1.5, -1.3], [1.45, -0.9], [1.3, 1.15], [-1.35, 1.0]].forEach(([px, py], k) => {
        const twinkle = Math.sin(a * 2 + k * 1.7);
        if (twinkle > 0.5) s.g.cross(px * R, py * R, WHITE, 1);
        else if (twinkle > -0.4) s.g.dot(px * R, py * R, T[0]);
    });
    s.glow = [T[1], 1.8];
};

const paintPlanet = (s) => {
    const { g, T, R, a } = s;
    const Rp = R * 0.9;
    const tilt = -0.38;
    const bands = [T[1], T[2], T[1], T[3], T[2]];
    g.paintBox(0, 0, Rp + 1, Rp + 1, (x, y) => {
        const d = Math.hypot(x, y);
        if (d > Rp) return null;
        const idx = Math.floor(((y / Rp + 1) / 2) * 5 + Math.sin(x * 0.28 + a) * 0.35);
        let color = bands[clamp(idx, 0, 4)];
        if (x * 0.6 + y * 0.8 > Rp * 0.45) color = mix(color, T[4], 0.45);
        return d > Rp - 1.1 && x + y < 0 ? mix(color, WHITE, 0.4) : color;
    });
    const ring = (x, y) => {
        const [u, v] = rotate(x, y, -tilt);
        const e = Math.hypot(u / (R * 1.6), v / (R * 0.48));
        return { e, v };
    };
    g.paint((x, y) => {
        const { e, v } = ring(x, y);
        if (e > 1 || e < 0.72) return null;
        if (v < 0 && Math.hypot(x, y) < Rp) return null;
        if (e < 0.8) return T[2];
        return e > 0.93 ? T[1] : T[0];
    });
    const m = a * s.dir * -1 + 0.6;
    const [mu, mv] = rotate(Math.cos(m) * R * 1.45, Math.sin(m) * R * 0.5, tilt);
    if (Math.sin(m) > 0 || Math.hypot(mu, mv) > Rp + 1) g.disc(mu, mv, 1.9, T[0]);
    s.glow = [T[2], 1.8];
};

const paintStorm = (s) => {
    const { g, T, R, a } = s;
    const discs = [[-R * 0.62, R * 0.05, R * 0.5], [0, -R * 0.45, R * 0.66], [R * 0.64, 0, R * 0.52], [0, R * 0.05, R * 0.6]];
    const cloud = chainBody(discs);
    const cut = R * 0.36;
    const yShift = -R * 0.45;
    g.paint((x, y) => {
        const yy = y - yShift;
        if (yy > cut || !cloud(x, yy)) return null;
        if (!cloud(x, yy + 1.5)) return mix(T[1], T[0], 0.35);
        if (yy < -R * 0.5) return T[1];
        return yy < R * 0.02 ? T[2] : T[3];
    });
    if (Math.sin(a * 2) > -0.25) {
        const pts = [[R * 0.1, R * 0.0], [-R * 0.22, R * 0.55], [R * 0.2, R * 0.6], [-R * 0.12, R * 1.25]];
        g.paint((x, y) => {
            let d = 99;
            for (let i = 0; i < pts.length - 1; i += 1) d = Math.min(d, distToSegment(x, y, pts[i], pts[i + 1]));
            if (d <= 0.9) return WHITE;
            return d <= 1.9 ? T[0] : null;
        });
    }
    for (let k = 0; k < 7; k += 1) {
        const u = frac(s.f * 2 + k * 0.37);
        const x = -R * 1.05 + k * R * 0.35;
        if (Math.abs(x) > R * 0.9 && k % 2) continue;
        g.rect(x, R * 0.1 + u * R * 1.3, 1, 2, alpha(T[1], 0.9 - u * 0.5));
    }
    s.glow = [T[2], 1.7];
};

const paintBoulder = (s) => {
    const { g, T, R, a, rng } = s;
    const K = 9;
    const radii = Array.from({ length: K }, () => R * (0.82 + rng() * 0.3));
    const rot = a * s.dir;
    const sector = (th) => {
        const q = frac((th - rot) / TAU) * K;
        const k = Math.floor(q) % K;
        return { k, f: q - Math.floor(q) };
    };
    const radiusAt = (th) => {
        const { k, f } = sector(th);
        return radii[k] * (1 - f) + radii[(k + 1) % K] * f;
    };
    g.paintBox(0, 0, R * 1.5, R * 1.5, (x, y) => {
        const d = Math.hypot(x, y);
        const th = Math.atan2(y, x);
        const r = radiusAt(th);
        if (d > r) return null;
        const { k } = sector(th);
        const facet = Math.cos(rot + (k + 0.5) / K * TAU + 2.2);
        const base = facet > 0.55 ? T[1] : facet > 0 ? T[2] : facet > -0.55 ? T[3] : mix(T[3], T[4], 0.55);
        return d > r - 1.1 && facet > -0.2 ? T[0] : base;
    });
    for (let k = 0; k < 2; k += 1) {
        const p = polar(rot + k * 2.4 + 0.5, R * 0.9);
        g.line(p[0] * 0.3, p[1] * 0.3, p[0] * 0.75, p[1] * 0.75, T[4]);
    }
    for (let k = 0; k < 3; k += 1) {
        const t = a * s.dir * -1 + k * TAU / 3;
        const px = Math.cos(t) * R * 1.4;
        const py = Math.sin(t) * R * 0.5;
        g.disc(px, py, k === 0 ? 2 : 1.4, k % 2 ? T[2] : T[1]);
    }
    for (let k = 0; k < 4; k += 1) {
        const u = frac(s.f + k / 4);
        g.dot((k - 1.5) * R * 0.5, R * 1.0 + u * 3, alpha(T[2], 1 - u));
    }
    s.glow = [T[2], 1.2];
};

const paintHeart = (s) => {
    const { g, T, R, a } = s;
    const beat = 1 + 0.08 * Math.max(0, Math.sin(a * 2));
    const heart = (x, y, scale, dx = 0, dy = 0) => {
        const u = (x - dx) / (R * 0.82 * scale);
        const v = -(y - dy) / (R * 0.82 * scale) + 0.12;
        return (sq(u) + sq(v) - 1) ** 3 - sq(u) * v ** 3 <= 0;
    };
    g.paintBox(0, 0, R * 1.4, R * 1.4, (x, y) => {
        if (!heart(x, y, beat)) return null;
        if (!heart(x, y - 1.6, beat)) return T[3];
        if (heart(x, y, beat * 0.74, -R * 0.08, -R * 0.1)) return T[1];
        return T[2];
    });
    g.ellipse(-R * 0.45, -R * 0.4, 1.7, 2.8, T[0]);
    g.dot(-R * 0.2, -R * 0.62, WHITE);
    const pattern = ['.X.X.', 'XXXXX', '.XXX.', '..X..'];
    for (let k = 0; k < 3; k += 1) {
        const u = frac(s.f + k / 3);
        const px = (k - 1) * R * 0.9 + Math.sin(u * TAU) * 1.5;
        const py = -R * 0.2 - u * R * 1.3;
        pattern.forEach((row, j) => [...row].forEach((cell, i) => {
            if (cell === 'X') g.dot(px + i - 2, py + j - 2, alpha(k % 2 ? T[1] : T[0], 1 - u * 0.8));
        }));
    }
    s.glow = [T[2], 2.1];
};

const paintPortal = (s) => {
    const { g, T, R, a } = s;
    const rx = R * 0.82;
    const ry = R * 1.32;
    g.paintBox(0, 0, rx + 1, ry + 1, (x, y) => {
        const nx = x / rx;
        const ny = y / ry;
        const e = Math.hypot(nx, ny);
        if (e > 1) return null;
        const th = Math.atan2(ny, nx);
        if (e > 0.78) {
            if (e > 0.94) return T[2];
            return Math.floor(frac((th + a * s.dir) / TAU) * 14) % 2 ? T[0] : T[1];
        }
        const q = frac(3 * th / TAU + e * 0.9 - a / TAU * s.dir);
        if (e < 0.08) return WHITE;
        if (q < 0.22) return mix(T[3], T[2], 0.4);
        return q < 0.4 ? T[3] : T[4];
    });
    for (let k = 0; k < 4; k += 1) {
        const t = a * s.dir + k * TAU / 4;
        if (Math.sin(a * 2 + k) > -0.4) g.dot(Math.cos(t) * rx * 0.5, Math.sin(t) * ry * 0.5, T[0]);
    }
    for (let k = 0; k < 4; k += 1) {
        const t = -a * s.dir + k * TAU / 4 + 0.4;
        g.diamond(Math.cos(t) * rx * 1.3, Math.sin(t) * ry * 1.12, k % 2 ? T[1] : T[0], k % 2 ? 1 : 0);
    }
    s.glow = [T[2], 2.2];
};

const paintGalaxy = (s) => {
    const { g, T, R, a, rng } = s;
    g.ellipse(0, 0, R * 1.35, R * 1.0, alpha(T[3], 0.28));
    g.ellipse(0, 0, R * 0.8, R * 0.6, alpha(T[2], 0.3));
    const spin = a * s.dir;
    const count = 80;
    for (let arm = 0; arm < 2; arm += 1) {
        for (let i = 0; i < count; i += 1) {
            const t = i / count;
            const jitter = (rng() - 0.5) * 0.35;
            const theta = arm * Math.PI + t * 3.6 + spin + jitter;
            const r = 2 + t * R * 1.45 + (rng() - 0.5) * 2;
            const [x, y] = rotate(Math.cos(theta) * r, Math.sin(theta) * r * 0.74, -0.35);
            if (Math.sin(a * 2 + i * 1.3 + arm) > 0.88) continue;
            const color = t < 0.25 ? WHITE : t < 0.5 ? T[0] : t < 0.75 ? T[1] : T[2];
            if (i % 11 === 0) g.cross(x, y, color, 1);
            else g.dot(x, y, color);
        }
    }
    g.disc(0, 0, 2.6, T[0]);
    g.disc(0, 0, 1.4, WHITE);
    s.glow = [T[2], 2.2];
};

const paintCore = (s) => {
    const { g, T, R, a } = s;
    const arcRing = (radius, thick, count, rot, colorFn) => g.paintBox(0, 0, radius + 2, radius + 2, (x, y) => {
        const d = Math.hypot(x, y);
        if (Math.abs(d - radius) > thick / 2) return null;
        const q = frac((Math.atan2(y, x) - rot) / TAU * count);
        return q < 0.64 ? colorFn(d - radius) : null;
    });
    arcRing(R * 1.18, 2.4, 6, a * s.dir, (off) => (off < 0 ? T[1] : T[2]));
    arcRing(R * 0.84, 1.8, 4, -a * 2 * s.dir, (off) => (off < 0 ? T[0] : T[1]));
    const inner = R * (0.46 + 0.08 * Math.sin(a * 2));
    g.disc(0, 0, inner, T[1]);
    g.disc(-0.8, -0.8, inner * 0.7, T[0]);
    g.disc(-1.4, -1.4, inner * 0.3, WHITE);
    for (let k = 0; k < 4; k += 1) {
        const p = polar(k * Math.PI / 2 + a * s.dir, R * 1.18);
        g.diamond(p[0], p[1], T[0], 1);
    }
    s.glow = [T[1], 2.3];
};

const paintSkull = (s) => {
    const { g, T, R, a } = s;
    const jaw = Math.max(0, Math.sin(a * 2)) * 1.6;
    const bone = (x, y) => sq(x / (R * 0.98)) + sq((y + R * 0.2) / (R * 0.88)) <= 1
        || (Math.abs(x) <= R * 0.58 && y >= R * 0.4 + jaw && y <= R * 0.98 + jaw && sq(x / (R * 0.62)) + sq((y - R * 0.5 - jaw) / (R * 0.6)) <= 1);
    g.paint((x, y) => {
        if (!bone(x, y)) return null;
        if (!bone(x - 1.3, y - 1.3) || !bone(x + 1.3, y + 1.3)) return T[2];
        return x > R * 0.3 || y > R * 0.55 + jaw ? T[1] : T[0];
    });
    for (const side of [-1, 1]) {
        const ex = side * R * 0.4;
        g.ellipse(ex, -R * 0.22, R * 0.27, R * 0.3, T[4]);
        if (Math.sin(a * 2 + side) > -0.5) g.dot(ex + side * 0.3, -R * 0.2, T[1]);
    }
    g.paint((x, y) => (Math.abs(x) <= 1.6 * (1 - (R * 0.12 - y) / 4) && y > R * 0.12 && y < R * 0.3 ? T[4] : null));
    for (let k = -2; k <= 2; k += 1) g.rect(k * 2 - 0.5, R * 0.62 + jaw, 1, 3, T[2]);
    g.rect(-R * 0.5, R * 0.62 + jaw, R, 1, T[2]);
    for (let k = 0; k < 3; k += 1) {
        const u = frac(s.f + k / 3);
        g.dot((k - 1) * R * 0.5 + Math.sin(u * TAU + k) * 1.5, -R * 1.2 - u * 4, alpha(T[1], 1 - u * 0.7));
    }
    s.glow = [T[2], 1.8];
};

const paintCoin = (s) => {
    const { g, T, R, a } = s;
    const c = Math.cos(a);
    const rx = Math.max(1.2, R * Math.abs(c));
    const ry = R * 1.02;
    const inside = (x, y, ax, ay, ox = 0) => sq((x - ox) / ax) + sq(y / ay) <= 1;
    g.paint((x, y) => (inside(x, y, rx, ry, 2.2) ? T[3] : null));
    g.paint((x, y) => {
        if (!inside(x, y, rx, ry)) return null;
        if (!inside(x, y, rx - 1.6, ry - 1.6)) return T[2];
        if (rx < 3) return T[1];
        const nx = (x / rx);
        const ny = y / ry;
        if (c > 0) return Math.abs(nx) * 1.1 + Math.abs(ny) * 1.1 <= 0.55 ? T[0] : (nx + ny < -0.2 ? mix(T[1], T[0], 0.3) : T[1]);
        const ring = Math.abs(Math.hypot(nx, ny) - 0.52);
        return ring < 0.1 ? T[0] : T[1];
    });
    if (Math.abs(c) > 0.3) g.cross(R * 0.7 * Math.sign(c), -R * 0.75, WHITE, Math.sin(a * 3) > 0 ? 2 : 1);
    g.dot(-R * 1.2, R * 0.6, T[0]);
    g.dot(R * 1.25, -R * 0.2, T[1]);
    s.glow = [T[1], 2];
};

// --- Weapons, magic & elements --------------------------------------------------------
const paintMeteor = (s) => {
    const { g, T, R, a } = s;
    const head = [R * 0.62 + Math.sin(a) * 0.8, -R * 0.62];
    const segs = (scale, width) => {
        const list = [];
        for (let i = 0; i <= 9; i += 1) {
            const t = i / 9;
            const wob = Math.sin(a * 2 + t * 4) * 1.1 * t;
            list.push([head[0] - t * R * 2.0 + wob, head[1] + t * R * 2.0 + wob, (R * 0.62 * (1 - t) ** 0.9 + 0.4) * scale * width]);
        }
        return list;
    };
    const outer = chainBody(segs(1, 1));
    const mid = chainBody(segs(0.66, 1));
    const inner = chainBody(segs(0.34, 1));
    g.paint((x, y) => {
        if (!outer(x, y)) return null;
        if (inner(x, y)) return T[0];
        return mid(x, y) ? T[1] : T[2];
    });
    const rock = R * 0.58;
    g.paintBox(head[0], head[1], rock + 1, rock + 1, (x, y) => {
        const d = Math.hypot(x - head[0], y - head[1]);
        if (d > rock) return null;
        if (d > rock - 1.2) return x - y > head[0] - head[1] ? T[0] : T[1];
        return Math.hypot(x - head[0] - 2, y - head[1] + 1.5) < 1.7 ? T[2] : mix(T[3], T[4], 0.35);
    });
    for (let k = 0; k < 5; k += 1) {
        const u = frac(s.f + k / 5);
        const px = head[0] - u * R * 2.1 + (k % 2 ? 3 : -3);
        const py = head[1] + u * R * 2.1 + (k % 2 ? -2 : 2);
        g.dot(px, py, u < 0.6 ? T[0] : T[2]);
    }
    s.glow = [T[2], 2.1];
};

const paintIcicles = (s) => {
    const { g, T, R, a, rng } = s;
    const base = R * 0.78;
    const xs = [-0.95, -0.48, 0, 0.5, 0.97];
    const heights = [0.72, 1.18, 1.62, 1.1, 0.78].map((h) => h * R * (0.9 + 0.2 * rng()) * (1 + 0.03 * Math.sin(a * 2 + h)));
    g.ellipse(0, base + 1, R * 1.25, 2.4, alpha(T[1], 0.7));
    const order = [0, 4, 1, 3, 2];
    for (const k of order) {
        const xk = xs[k] * R;
        const h = heights[k];
        const w = R * (k === 2 ? 0.33 : 0.26);
        g.paint((x, y) => {
            if (y < -h || y > base) return null;
            const half = w * (y + h) / (h + base);
            if (Math.abs(x - xk) > half) return null;
            if (Math.abs(x - xk) < 0.55) return mix(WHITE, T[0], 0.4);
            const near = (y + h) / (h + base);
            return x < xk ? (near < 0.45 ? T[0] : T[1]) : (near < 0.45 ? T[2] : T[3]);
        });
    }
    const glint = Math.sin(a * 2);
    g.cross(xs[2] * R, -heights[2] - 1.5, WHITE, glint > 0.2 ? 2 : 1);
    for (let k = 0; k < 3; k += 1) {
        const u = frac(s.f + k / 3);
        g.diamond((k - 1) * R * 0.75, -R * 0.2 + u * R * 1.1, alpha(T[0], 1 - u * 0.6), 0);
    }
    s.glow = [T[1], 1.9];
};

const paintCrystals = (s) => {
    const { g, T, R, a } = s;
    const base = R * 0.85;
    const cols = [[-0.66, 0.36, 1.05], [0.72, 0.34, 0.9], [0, 0.46, 1.5]];
    g.ellipse(0, base + 1, R * 1.2, 2.2, alpha(T[3], 0.5));
    for (const [cx, hw, hh] of cols) {
        const xk = cx * R;
        const w = hw * R;
        const h = hh * R * (1 + 0.025 * Math.sin(a * 2 + cx * 3));
        const cap = w * 1.05;
        g.paint((x, y) => {
            if (y < -h || y > base) return null;
            const dx = x - xk;
            if (y < -h + cap) {
                if (Math.abs(dx) > w * (y + h) / cap) return null;
                return dx < 0 ? T[0] : T[2];
            }
            if (Math.abs(dx) > w) return null;
            if (dx < -w * 0.55) return mix(T[0], T[1], 0.5);
            if (dx < w * 0.2) return T[1];
            return dx < w * 0.7 ? T[2] : T[3];
        });
    }
    cols.forEach(([cx, , hh], k) => {
        if (Math.sin(a * 2 + k * 2.1) > 0.2) g.cross(cx * R, -hh * R - 2, WHITE, 1 + (k === 2 ? 1 : 0));
    });
    s.glow = [T[1], 1.9];
};

const paintLeaves = (s) => {
    const { g, T, R, a } = s;
    const n = 5;
    for (let k = 0; k < n; k += 1) {
        const axis = k * TAU / n + a * s.dir + 0.7;
        const lengths = R * 1.2;
        const width = R * 0.36;
        const light = k % 2 ? T[1] : T[0];
        const dark = k % 2 ? T[2] : T[1];
        g.paintBox(0, 0, R * 1.5, R * 1.5, (x, y) => {
            const [u0, v] = rotate(x, y, -axis);
            const u = (u0 - R * 0.2) / lengths;
            if (u < 0 || u > 1) return null;
            if (Math.abs(v) > width * Math.sin(Math.PI * u) ** 0.8) return null;
            if (Math.abs(v) < 0.6) return T[3];
            if (u > 0.9) return T[0];
            return v < 0 ? light : dark;
        });
    }
    g.disc(0, 0, R * 0.3, T[0]);
    g.ringOutline(0, 0, R * 0.3, R * 0.3, T[2], 1);
    for (let k = 0; k < 3; k += 1) {
        const u = frac(s.f + k / 3);
        const x = (k - 1) * R * 0.9 + Math.sin(u * TAU) * 2;
        g.rect(x, -R * 0.6 + u * R * 1.9, 2, 1, alpha(k % 2 ? T[1] : T[2], 1 - u * 0.5));
    }
    s.glow = [T[2], 1.8];
};

const paintWind = (s) => {
    const { g, T, R, a } = s;
    [-1, 0, 1].forEach((slot, index) => {
        const y0 = slot * R * 0.64;
        const phase = slot * 1.3;
        const at = (t) => [-R * 1.5 + 3 * R * t, y0 + Math.sin(t * TAU * 1.1 + a * s.dir + phase) * R * 0.3];
        const stamp = (scale, color) => {
            for (let t = 0; t <= 1; t += 0.014) {
                const [x, y] = at(t);
                g.disc(x, y, (Math.sin(Math.PI * t) ** 0.8 * R * 0.14 + 0.35) * scale, color);
            }
        };
        stamp(1, mix(T[1], T[2], 0.5));
        stamp(0.62, T[1]);
        stamp(0.28, T[0]);
        const [ex, ey] = at(index % 2 ? 0.98 : 0.95);
        g.ringOutline(ex + 1, ey, R * 0.27, R * 0.27, T[0], 1);
    });
    for (let k = 0; k < 5; k += 1) {
        const u = frac(s.f + k * 0.21);
        g.dot(-R * 1.3 + u * R * 2.6, (k - 2) * R * 0.5 + Math.sin(u * TAU + k) * 2, k % 2 ? T[0] : T[1]);
    }
    s.glow = [T[1], 1.5];
};

const paintBeam = (s) => {
    const { g, T, R, a } = s;
    const L = R * 1.42;
    const th = R * (0.3 + 0.05 * Math.sin(a * 2));
    g.paintBox(0, 0, L + 2, th + 2, (x, y) => {
        const ax = Math.abs(x) / L;
        if (ax > 1) return null;
        const half = th * (1 - ax ** 3);
        const ay = Math.abs(y);
        if (ay > half) return null;
        const dash = frac(x / (R * 0.7) - s.f * 2 * s.dir) < 0.3;
        if (ay <= half * 0.34) return WHITE;
        if (ay <= half * 0.62) return dash ? WHITE : T[0];
        return ay <= half * 0.85 ? T[1] : T[2];
    });
    g.disc(-L, 0, R * 0.5, T[2]);
    g.disc(-L, 0, R * 0.34, T[0]);
    g.disc(-L, 0, R * 0.16, WHITE);
    const flare = 1 + (Math.sin(a * 2) > 0 ? 1 : 0);
    g.cross(L, 0, T[0], Math.round(R * 0.45 + flare));
    g.diamond(L, 0, WHITE, 2);
    for (let k = 0; k < 4; k += 1) {
        const u = frac(s.f + k / 4);
        g.dot(-L * 0.6 + u * L * 1.5, (k % 2 ? 1 : -1) * (th + 1.5 + u * 3), alpha(T[1], 1 - u));
    }
    s.glow = [T[1], 2.5];
};

const paintHealCross = (s) => {
    const { g, T, R, a } = s;
    const k = 1 + 0.05 * Math.sin(a * 2);
    const plus = (x, y, w, l) => (Math.abs(x) <= w && Math.abs(y) <= l) || (Math.abs(y) <= w && Math.abs(x) <= l);
    const w = R * 0.34 * k;
    const l = R * 1.12 * k;
    g.paint((x, y) => {
        if (!plus(x, y, w, l)) return null;
        if (!plus(x - 1, y - 1, w, l)) return T[3];
        if (plus(x + 0.6, y + 0.6, w - 1.5, l - 1.5)) return plus(x + 1.2, y + 1.2, w - 3, l - 3) ? T[0] : T[1];
        return T[2];
    });
    for (let i = 0; i < 3; i += 1) {
        const u = frac(s.f + i / 3);
        g.cross((i - 1) * R * 0.95 + Math.sin(u * TAU) * 1.5, R * 0.3 - u * R * 1.5, alpha(i % 2 ? T[0] : T[1], 1 - u * 0.7), 1);
    }
    const pulse = frac(s.f);
    g.ringOutline(0, 0, R * (0.9 + pulse * 0.6), R * (0.9 + pulse * 0.6), alpha(T[1], 0.8 * (1 - pulse)), 1);
    s.glow = [T[1], 2.1];
};

const paintWing = (s) => {
    const { g, T, R, a } = s;
    const flap = Math.sin(a) * 0.16;
    const root = [R * 0.18, R * 0.4];
    const feathers = 6;
    for (let k = feathers - 1; k >= 0; k -= 1) {
        const theta = -1.3 + k * 0.3 + flap * (1 - k * 0.1);
        const len = R * (1.55 - k * 0.06);
        const wid = R * 0.21;
        const light = k % 2 ? T[1] : T[0];
        for (const side of [-1, 1]) {
            g.paintBox(0, 0, R * 1.8, R * 1.8, (px, py) => {
                const x = (px) * side;
                const dx = x - root[0];
                const dy = py - root[1];
                const along = dx * Math.cos(theta) + dy * Math.sin(theta);
                const across = -dx * Math.sin(theta) + dy * Math.cos(theta);
                const u = along / len;
                if (u < 0 || u > 1) return null;
                if (Math.abs(across) > wid * Math.sin(Math.PI * Math.pow(u, 0.7))) return null;
                if (Math.abs(across) < 0.5) return T[2];
                return across > 0 ? mix(light, T[2], 0.4) : light;
            });
        }
    }
    g.disc(0, R * 0.2, R * 0.3, T[0]);
    g.ringOutline(0, R * 0.2, R * 0.3, R * 0.3, T[2], 1);
    for (let k = 0; k < 4; k += 1) {
        const u = frac(s.f + k / 4);
        g.dot((k - 1.5) * R * 0.7, R * 0.4 + u * R * 0.9, alpha(T[0], 1 - u));
    }
    s.glow = [T[1], 2];
};

const paintSword = (s) => {
    const { g, T, R, a } = s;
    const wobble = Math.sin(a) * 0.05;
    const turn = 0.78 + wobble;
    const tip = -R * 1.5;
    const shine = tip + R * 0.2 + frac(s.f) * R * 1.45;
    g.paint((x0, y0) => {
        const [x, y] = rotate(x0, y0, turn);
        if (y >= tip && y <= R * 0.38) {
            const hw = R * 0.22 * Math.min(1, (y - tip) / (R * 0.6));
            if (Math.abs(x) <= hw) {
                if (Math.abs(y - shine) < 1.1 && Math.abs(x) < hw) return WHITE;
                if (Math.abs(x) < 0.7) return T[2];
                return x < 0 ? mix(T[0], WHITE, 0.3) : T[1];
            }
        }
        if (Math.abs(y - R * 0.46) <= R * 0.1 && Math.abs(x) <= R * 0.62) return Math.abs(x) > R * 0.5 ? T[1] : T[2];
        if (y > R * 0.52 && y <= R * 1.0 && Math.abs(x) <= R * 0.11) return Math.floor(y / 1.5) % 2 ? T[3] : T[4];
        return Math.hypot(x, y - R * 1.1) <= R * 0.17 ? T[2] : null;
    });
    const [tx, ty] = rotate(0, tip, -turn);
    g.cross(tx, ty, WHITE, Math.sin(a * 2) > 0 ? 2 : 1);
    s.glow = [T[1], 2];
};

const paintRune = (s) => {
    const { g, T, R, a, rng } = s;
    const rot = a * s.dir;
    const Rr = R * 1.12;
    g.disc(0, 0, Rr, alpha(T[3], 0.45));
    g.paintBox(0, 0, Rr + 2, Rr + 2, (x, y) => {
        const d = Math.hypot(x, y);
        if (d > Rr || d < Rr - 2.4) return null;
        return Math.floor(frac((Math.atan2(y, x) - rot) / TAU) * 12) % 2 ? T[1] : T[2];
    });
    g.ringOutline(0, 0, Rr * 0.7, Rr * 0.7, T[3], 1.2);
    const glow = Math.sin(a * 2) > 0 ? T[0] : T[1];
    const grid = [[-1, -1], [0, -1], [1, -1], [-1, 0], [0, 0], [1, 0], [-1, 1], [0, 1], [1, 1]];
    for (let i = 0; i < 4; i += 1) {
        const p = grid[Math.floor(rng() * 9)];
        const q = grid[Math.floor(rng() * 9)];
        g.line(p[0] * R * 0.34, p[1] * R * 0.34, q[0] * R * 0.34, q[1] * R * 0.34, glow);
    }
    for (let k = 0; k < 6; k += 1) {
        const p = polar(-rot + k * TAU / 6, R * 1.35);
        g.diamond(p[0], p[1], k % 2 ? T[0] : T[1], k % 2 ? 0 : 1);
    }
    s.glow = [T[1], 2];
};

const paintMace = (s) => {
    const { g, T, R, a } = s;
    const rot = a * s.dir;
    const spikes = 8;
    for (let k = 0; k < spikes; k += 1) {
        const ang = rot + k * TAU / spikes;
        g.paintBox(0, 0, R * 1.6, R * 1.6, (x, y) => {
            const [along, across] = rotate(x, y, -ang);
            const u = (along - R * 0.6) / (R * 0.82);
            if (u < 0 || u > 1) return null;
            if (Math.abs(across) > R * 0.2 * (1 - u)) return null;
            if (u > 0.85) return T[0];
            return across < 0 ? T[1] : T[3];
        });
    }
    g.paintBox(0, 0, R, R, (x, y) => {
        const d = Math.hypot(x, y);
        if (d > R * 0.78) return null;
        if (d > R * 0.78 - 1.3) return T[4];
        if (Math.hypot(x + R * 0.25, y + R * 0.28) < R * 0.2) return T[0];
        if (Math.hypot(x + R * 0.18, y + R * 0.2) < R * 0.42) return T[1];
        return d > R * 0.55 ? T[3] : T[2];
    });
    s.glow = [T[2], 1.3];
};

const paintShockwave = (s) => {
    const { g, T, R } = s;
    g.ellipse(0, R * 0.35, R * 1.2, R * 0.4, alpha(T[3], 0.35));
    for (let k = 0; k < 3; k += 1) {
        const u = frac(s.f + k / 3 + 0.1);
        const rx = R * (0.35 + 1.25 * u);
        const color = u < 0.3 ? T[0] : u < 0.6 ? T[1] : T[2];
        g.ringOutline(0, R * 0.35, rx, rx * 0.36, alpha(color, 1 - u * 0.7), 3.4 * (1 - u * 0.6) + 0.6);
    }
    for (let k = 0; k < 6; k += 1) {
        const u = frac(s.f + k * 0.17 + 0.05);
        const x = (k - 2.5) * R * 0.32 * (0.5 + u);
        const y = R * 0.3 - R * 1.5 * (1 - sq(2 * u - 1)) * (0.6 + 0.1 * (k % 3));
        g.rect(x, y, 2, 2, k % 2 ? T[2] : T[1]);
    }
    const flash = 1 - frac(s.f + 0.1);
    g.ellipse(0, R * 0.35, R * 0.5 * flash + 1, R * 0.2 * flash + 0.6, T[0]);
    s.glow = [T[2], 2];
};

const paintPentagram = (s) => {
    const { g, T, R, a } = s;
    const rot = -Math.PI / 2 + Math.sin(a) * 0.15;
    const Ro = R * 1.0;
    const radius = (th, scale) => {
        const q = frac((th - rot) / (TAU / 5));
        return Ro * scale * (0.382 + 0.618 * Math.abs(2 * q - 1));
    };
    g.ringOutline(0, 0, R * 1.2, R * 1.2, T[2], 2.2);
    g.ringOutline(0, 0, R * 1.12, R * 1.12, alpha(T[1], 0.9), 1);
    g.paintBox(0, 0, R * 1.3, R * 1.3, (x, y) => {
        const d = Math.hypot(x, y);
        const th = Math.atan2(y, x);
        if (d > radius(th, 1)) return null;
        if (d > radius(th, 1) - 1.3) return T[0];
        if (d <= radius(th, 0.5)) return T[3];
        return T[1];
    });
    for (let k = 0; k < 5; k += 1) {
        const p = polar(rot + k * TAU / 5 - 0.0001, Ro * 1.02);
        g.disc(p[0], p[1], Math.sin(a * 2 + k) > 0 ? 1.6 : 1, WHITE);
    }
    g.disc(0, 0, 1.4, T[0]);
    s.glow = [T[2], 2];
};

const paintBubbles = (s) => {
    const { g, T, R, a } = s;
    const list = [[-0.35, 0.1, 0.62], [0.58, -0.38, 0.42], [0.48, 0.58, 0.34], [-0.62, -0.62, 0.27], [0.0, -0.98, 0.21], [-0.78, 0.7, 0.2]];
    list.forEach(([bx, by, br], k) => {
        const x = bx * R + Math.cos(a + k * 1.7) * 0.9;
        const y = by * R + Math.sin(a + k * 1.3) * 1.7;
        const r = br * R;
        g.disc(x, y, r, alpha(mix(T[1], T[2], 0.3), 0.45));
        g.ringOutline(x, y, r, r, alpha(mix(T[0], WHITE, 0.4), 0.95), 1.2);
        g.rect(x - r * 0.55, y - r * 0.6, Math.max(1, Math.round(r * 0.4)), 1, WHITE);
        g.dot(x + r * 0.45, y + r * 0.5, alpha(T[0], 0.9));
    });
    s.glow = [T[1], 1.6];
};

registerSprites([
    { label: 'Sprite creatures & worlds', motifs: {
        fxSlime: 'Slime', fxEye: 'Watching eye', fxMoon: 'Moon phase', fxPlanet: 'Ringed planet',
        fxStorm: 'Storm cloud', fxBoulder: 'Boulder', fxHeart: 'Heart', fxSkull: 'Skull',
        fxCoin: 'Spinning coin', fxGalaxy: 'Galaxy', fxPortal: 'Portal gate', fxCore: 'Energy core'
    } },
    { label: 'Sprite magic & arms', motifs: {
        fxMeteor: 'Meteor', fxIcicles: 'Ice spikes', fxCrystals: 'Crystal cluster', fxLeaves: 'Leaf swirl',
        fxWind: 'Wind gust', fxBeam: 'Laser beam', fxHealCross: 'Healing cross', fxWing: 'Feather wings',
        fxSword: 'Sword', fxRune: 'Rune seal', fxMace: 'Spiked ball', fxShockwave: 'Ground shockwave',
        fxPentagram: 'Pentagram', fxBubbles: 'Bubble cluster'
    } }
], {
    fxSlime: paintSlime, fxEye: paintEye, fxMoon: paintMoon, fxPlanet: paintPlanet,
    fxStorm: paintStorm, fxBoulder: paintBoulder, fxHeart: paintHeart, fxSkull: paintSkull,
    fxCoin: paintCoin, fxGalaxy: paintGalaxy, fxPortal: paintPortal, fxCore: paintCore,
    fxMeteor: paintMeteor, fxIcicles: paintIcicles, fxCrystals: paintCrystals, fxLeaves: paintLeaves,
    fxWind: paintWind, fxBeam: paintBeam, fxHealCross: paintHealCross, fxWing: paintWing,
    fxSword: paintSword, fxRune: paintRune, fxMace: paintMace, fxShockwave: paintShockwave,
    fxPentagram: paintPentagram, fxBubbles: paintBubbles
});
