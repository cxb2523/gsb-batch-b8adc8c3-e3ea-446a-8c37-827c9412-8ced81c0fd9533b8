// Twenty more cel-shaded sprite painters: relics, tools, spirits and nature.
// Same conventions as SpriteArt.js / SpriteMore.js: each painter receives
// { g, T, R, a, f, dir, rng, recipe, glow } and uses `a`/`f` only through
// periodic functions with whole-number frequencies. Spawned accents use
// frac(f + offset) with an offset that keeps every spawn away from the seam.
import {
    TAU, WHITE, clamp, frac, angDist, mix, alpha, polar, rotate, distToSegment, registerSprites
} from './SpriteArt.js?v=4';

const sq = (value) => value * value;
const smooth = (from, to, value) => {
    const t = clamp((value - from) / (to - from), 0, 1);
    return t * t * (3 - 2 * t);
};

// --- Relics & tools ----------------------------------------------------------------
const paintPotion = (s) => {
    const { g, T, R, a } = s;
    const cy = R * 0.38;
    const br = R * 0.98;
    const neckW = R * 0.3;
    const neckTop = cy - br - R * 0.5;
    const level = cy - br * 0.1;
    const glass = mix(T[0], WHITE, 0.35);
    const inside = (x, y) => Math.hypot(x, y - cy) <= br || (Math.abs(x) <= neckW && y >= neckTop && y <= cy);
    const deep = (x, y) => Math.hypot(x, y - cy) <= br - 1.2 || (Math.abs(x) <= neckW - 1.1 && y >= neckTop + 0.5 && y <= cy);
    g.paintBox(0, cy - br * 0.4, br + 1, br * 1.5 + 2, (x, y) => {
        if (!inside(x, y)) return null;
        if (!deep(x, y)) return x < -br * 0.3 && y < cy ? WHITE : glass;
        const surface = level + Math.sin(x * 0.45 + a) * 1.1 + Math.sin(a * 2) * 0.6;
        if (y < surface) return alpha(mix(T[1], WHITE, 0.6), 0.32);
        if (y < surface + 1.2) return mix(T[0], T[1], 0.3);
        if (Math.hypot(x + br * 0.25, y - cy - br * 0.1) < br * 0.45) return T[1];
        return y > cy + br * 0.62 ? T[3] : T[2];
    });
    const cork = mix(T[3], [150, 98, 58], 0.55);
    const corkW = Math.round(neckW * 2 + 1);
    g.rect(-neckW - 0.5, neckTop - 2.6, corkW, 3, cork);
    g.rect(-neckW - 0.5, neckTop - 2.6, corkW, 1, mix(cork, WHITE, 0.3));
    g.rect(-br * 0.62, cy - br * 0.35, 1, Math.max(2, Math.round(br * 0.55)), WHITE);
    g.dot(-br * 0.42, cy - br * 0.62, WHITE);
    for (let k = 0; k < 4; k += 1) {
        const u = frac(s.f * 2 + k / 4 + 0.06);
        if (u > 0.88) continue;
        const y = cy + br * 0.7 - u * (cy + br * 0.7 - level);
        const x = (k - 1.5) * br * 0.32 + Math.sin(u * TAU + k) * 1.1;
        if (k % 2) g.dot(x, y, mix(T[0], WHITE, 0.4));
        else g.hollow(x, y, alpha(mix(T[0], WHITE, 0.3), 0.85));
    }
    for (let k = 0; k < 2; k += 1) {
        const u = frac(s.f + k / 2 + 0.2);
        if (u < 0.8) g.dot(Math.sin(u * TAU + k * 2) * 1.6 + (k ? 1 : -1), neckTop - 4 - u * R * 0.7, alpha(mix(T[1], WHITE, 0.5), 1 - u));
    }
    s.glow = [T[1], 2];
};

const paintBomb = (s) => {
    const { g, T, R, a } = s;
    const cy = R * 0.28;
    const br = R * 0.95;
    const shell = mix(T[4], [22, 20, 30], 0.45);
    const shellMid = mix(T[3], shell, 0.45);
    const shellHi = mix(T[2], WHITE, 0.15);
    const pulse = Math.max(0, Math.sin(a * 2));
    g.paintBox(0, cy, br + 1, br + 1, (x, y) => {
        const d = Math.hypot(x, y - cy);
        if (d > br) return null;
        const hl = Math.hypot(x + br * 0.38, y - cy + br * 0.4);
        if (hl < br * 0.14) return WHITE;
        if (hl < br * 0.38) return shellHi;
        if (hl < br * 0.72) return shellMid;
        if (d > br - 1.3 && x + (y - cy) > br * 0.4) return mix(T[2], shell, 0.35);
        return shell;
    });
    const capW = Math.round(br * 0.64);
    g.rect(-br * 0.32, cy - br - 1.6, capW, 3, T[3]);
    g.rect(-br * 0.32, cy - br - 1.6, capW, 1, mix(T[2], WHITE, 0.2));
    const fuse = (t) => [br * 0.05 + t * br * 0.55 + Math.sin(t * 3.2) * 1.2, cy - br - 1.8 - t * br * 0.62];
    const rope = mix([196, 166, 122], T[1], 0.25);
    for (let t = 0; t <= 1.001; t += 0.06) {
        const [x, y] = fuse(t);
        g.dot(x, y, rope);
    }
    const [sx, sy] = fuse(1);
    g.cross(sx, sy, mix(T[0], WHITE, 0.4), Math.sin(a * 4) > 0 ? 2 : 1);
    g.dot(sx, sy, WHITE);
    for (let k = 0; k < 5; k += 1) {
        const u = frac(s.f * 2 + k / 5 + 0.03);
        if (u > 0.85) continue;
        const th = -Math.PI / 2 + (k - 2) * 0.55 + Math.sin(k * 3.1) * 0.3;
        const p = polar(th, 1.5 + u * R * 0.6);
        g.dot(sx + p[0], sy + p[1] + u * u * 3, u < 0.4 ? T[0] : T[1]);
    }
    if (pulse > 0.75) g.ringOutline(0, cy, br + 1.4, br + 1.4, alpha(T[1], 0.5), 1);
    s.glow = [T[1], 1.5 + pulse * 0.6];
};

const paintShuriken = (s) => {
    const { g, T, R, a } = s;
    const rot = a * 2 * s.dir;
    const Rs = R * 1.32;
    const blade = (th) => frac(4 * (th - rot) / TAU);
    g.paintBox(0, 0, Rs + 1, Rs + 1, (x, y) => {
        const d = Math.hypot(x, y);
        if (d > Rs || d < R * 0.17) return null;
        const th = Math.atan2(y, x);
        const q = blade(th);
        const r = Rs * (0.3 + 0.7 * (1 - q) ** 1.7);
        if (d > r) return null;
        if (d < R * 0.3) return T[3];
        if (d > r - 1.2) return q < 0.08 ? WHITE : T[3];
        const lit = Math.cos(th - 2.4) > 0;
        if (q < 0.5) return lit ? T[0] : T[1];
        return lit ? T[1] : T[2];
    });
    g.ringOutline(0, 0, R * 0.22, R * 0.22, mix(T[0], WHITE, 0.4), 1);
    g.paintBox(0, 0, Rs + 3, Rs + 3, (x, y) => {
        if (Math.abs(Math.hypot(x, y) - Rs * 1.1) > 0.6) return null;
        const q = blade(Math.atan2(y, x));
        const trail = s.dir > 0 ? q : 1 - q;
        return trail > 0.55 && trail < 0.92 ? alpha(T[1], (trail - 0.5) * 1.6) : null;
    });
    s.glow = [T[2], 1.8];
};

const paintArrow = (s) => {
    const { g, T, R, a } = s;
    const L = R * 1.55;
    const c = Math.cos(-Math.PI / 4);
    const n = Math.sin(-Math.PI / 4);
    const bob = Math.sin(a) * 1.3;
    g.paintBox(0, 0, L, L, (x, y) => {
        const u = x * c + y * n - bob;
        const v = -x * n + y * c;
        const av = Math.abs(v);
        if (u >= L * 0.45 && u <= L) {
            const w = (L - u) * 0.62 + 0.3;
            if (av > w) return u < L * 0.52 && av <= 0.9 ? T[2] : null;
            if (av > w - 1) return v < 0 ? T[0] : T[3];
            return v < 0 ? mix(T[0], WHITE, 0.35) : T[1];
        }
        if (u >= -L * 0.8 && u < L * 0.45 && av <= 0.9) return v < 0 ? T[1] : T[2];
        const tail = u + av * 0.8;
        if (av > 0.6 && av <= 0.9 + R * 0.45 && tail <= -L * 0.55 && tail >= -L * 0.95) {
            return Math.floor((tail + L) * 0.9) % 2 ? T[1] : T[2];
        }
        return null;
    });
    const tip = [Math.cos(-Math.PI / 4) * (L + bob), Math.sin(-Math.PI / 4) * (L + bob)];
    g.dot(tip[0] - 0.5, tip[1] + 0.5, WHITE);
    for (let k = 0; k < 4; k += 1) {
        const u = frac(s.f * 2 + k / 4 + 0.1);
        if (u > 0.85) continue;
        const along = L * 0.35 - u * L * 1.15 + bob;
        const side = (k % 2 ? 1 : -1) * (2.4 + (k > 1 ? 1.2 : 0));
        const x0 = along * c - side * n;
        const y0 = along * n + side * c;
        g.line(x0, y0, x0 - c * 2.4, y0 - n * 2.4, alpha(k % 2 ? T[0] : T[1], 1 - u * 0.7));
    }
    s.glow = [T[1], 1.9];
};

const paintHourglass = (s) => {
    const { g, T, R, a } = s;
    const q = a / Math.PI;
    const half = Math.floor(q);
    const p = q - half;
    const rot = Math.PI * (half + smooth(0.84, 1, p));
    const fall = clamp(p / 0.84, 0, 1);
    const H = R * 1.15;
    const W = R * 0.88;
    const width = (y) => W * Math.pow(Math.abs(y) / H, 0.85) + 0.9;
    const sand = T[1];
    const sandHi = T[0];
    const frame = T[3];
    const frameHi = mix(T[2], T[3], 0.3);
    const glass = alpha(mix(T[0], WHITE, 0.5), 0.3);
    const rim = mix(T[0], WHITE, 0.45);
    const reach = Math.hypot(W + 2, H + 3) + 1;
    const topSurface = -H * Math.sqrt(1 - fall) * 0.95;
    const pileTop = H - H * Math.sqrt(fall) * 0.95;
    g.paintBox(0, 0, reach, reach, (x, y) => {
        const [lx, ly] = rotate(x, y, -rot);
        const ax = Math.abs(lx);
        const ay = Math.abs(ly);
        if (ay > H && ay <= H + 2.2) return ax <= W + 1.6 ? (ay > H + 1.2 ? frame : frameHi) : null;
        if (ay > H) return null;
        if (ax >= W + 0.6 && ax <= W + 1.6) return frame;
        const w = width(ly);
        if (ax > w) return null;
        if (ax > w - 1) return rim;
        if (ly < 0) {
            if (fall < 0.98 && ly >= topSurface) return ly < topSurface + 1 ? sandHi : sand;
        } else {
            if (fall > 0.02 && ly >= pileTop - (1 - ax / W) * 1.5) return ly < pileTop + 0.5 ? sandHi : sand;
            if (fall > 0 && fall < 1 && ax < 0.6) return sand;
        }
        return glass;
    });
    for (let k = 0; k < 3; k += 1) {
        if (Math.sin(a * 2 + k * 2.1) > 0.3) {
            const point = polar(k * 2.1 + 0.6, R * 1.45);
            g.cross(point[0], point[1], T[0], 1);
        }
    }
    s.glow = [T[1], 1.7];
};

const paintLantern = (s) => {
    const { g, T, R, a } = s;
    const swing = Math.sin(a) * 0.22;
    const py = -R * 1.25;
    const metal = T[3];
    const metalHi = mix(T[2], T[3], 0.4);
    const flick = 0.85 + 0.15 * Math.sin(a * 3);
    g.paintBox(0, 0, R * 1.6, R * 1.6, (x, y) => {
        const [lx, ly] = rotate(x, y - py, -swing);
        const ax = Math.abs(lx);
        if (ly < R * 0.22) return Math.abs(Math.hypot(lx, ly) - R * 0.2) < 0.6 ? metal : null;
        if (ly < R * 0.5) return ax <= R * (0.32 + 0.45 * (ly - R * 0.22) / (R * 0.28)) ? (ly < R * 0.32 ? metalHi : metal) : null;
        if (ly <= R * 1.9) {
            if (ax > R * 0.68) return null;
            if (ax > R * 0.68 - 1.2 || ly < R * 0.5 + 1.2 || ly > R * 1.9 - 1.2) return ax > R * 0.3 && lx > 0 ? metal : metalHi;
            if (Math.abs(ax - R * 0.3) < 0.5) return alpha(metal, 0.7);
            const fy = ly - R * 1.28;
            const flame = sq(lx / (R * 0.2)) + sq(fy / (R * 0.36 * flick)) <= 1 || (fy < 0 && ax < R * 0.2 * (1 + fy / (R * 0.55 * flick)));
            if (flame) return Math.hypot(lx, fy - R * 0.08) < R * 0.12 ? WHITE : T[0];
            const d = Math.hypot(lx, fy);
            if (d < R * 0.45 * flick) return T[0];
            return d < R * 0.66 ? T[1] : T[2];
        }
        if (ly <= R * 2.1) return ax <= R * 0.8 ? metal : null;
        return null;
    });
    for (let k = 0; k < 2; k += 1) {
        const th = a * (k ? 2 : -2) + k * Math.PI;
        g.dot(Math.cos(th) * R * 1.25, Math.sin(th) * R * 0.5 + R * 0.1, k ? T[0] : mix(T[0], WHITE, 0.5));
    }
    s.glow = [T[1], 2.2];
};

const paintGear = (s) => {
    const { g, T, R, a } = s;
    const gears = [
        { cx: R * 0.82, cy: R * 0.72, r: R * 0.48, teeth: 4, holes: 3, rot: -a * 2 * s.dir + Math.PI / 4 },
        { cx: -R * 0.2, cy: -R * 0.15, r: R * 0.95, teeth: 8, holes: 4, rot: a * s.dir }
    ];
    for (const gear of gears) {
        const rBase = gear.r * 0.8;
        g.paintBox(gear.cx, gear.cy, gear.r + 1, gear.r + 1, (x, y) => {
            const dx = x - gear.cx;
            const dy = y - gear.cy;
            const d = Math.hypot(dx, dy);
            if (d > gear.r || d < gear.r * 0.16) return null;
            const th = Math.atan2(dy, dx);
            const tooth = Math.abs(frac(gear.teeth * (th - gear.rot) / TAU) - 0.5) < 0.24;
            if (d > rBase && !tooth) return null;
            if (d < gear.r * 0.3) return T[0];
            const hole = Math.abs(frac(gear.holes * (th - gear.rot) / TAU) - 0.5) < 0.17;
            if (hole && d > gear.r * 0.4 && d < gear.r * 0.62) return alpha(T[4], 0.65);
            const light = Math.cos(th - 2.3);
            if (d > rBase - 1.1 || d > gear.r - 1.1) return light > 0.3 ? T[0] : light > -0.3 ? T[1] : T[3];
            return light > 0 ? T[1] : T[2];
        });
    }
    if (Math.sin(a * 4) > 0.2) g.cross(R * 0.38, R * 0.28, WHITE, 1);
    s.glow = [T[2], 1.6];
};

const paintFeather = (s) => {
    const { g, T, R, a } = s;
    const sway = Math.sin(a) * 0.22;
    const bob = Math.sin(a * 2) * 0.8;
    const L = R * 1.45;
    const bend = R * 0.32;
    g.paintBox(0, 0, R * 1.7, R * 1.7, (x0, y0) => {
        const [x, y] = rotate(x0, y0 - bob, -sway - 0.35);
        if (y < -L || y > L * 1.05) return null;
        const dx = x - bend * (1 - (y / L) ** 2);
        const ax = Math.abs(dx);
        if (y > L * 0.62) return ax <= 0.6 ? mix(T[0], WHITE, 0.3) : null;
        const w = R * 0.62 * Math.sin(Math.PI * clamp((L * 0.62 - y) / (L * 1.62), 0, 1)) ** 0.75;
        if (ax > w) return null;
        if (ax <= 0.55) return mix(T[0], WHITE, 0.4);
        const notch = dx > 0 ? Math.abs(y + L * 0.1) < 0.6 && ax > w * 0.4 : Math.abs(y - L * 0.25) < 0.6 && ax > w * 0.5;
        if (notch) return null;
        if (ax > w - 1.1) return dx < 0 ? T[1] : T[3];
        if (frac((y + ax * 0.9) / 2.2) < 0.25) return dx < 0 ? T[0] : T[2];
        return dx < 0 ? T[1] : T[2];
    });
    for (let k = 0; k < 3; k += 1) {
        const u = frac(s.f + k / 3 + 0.15);
        if (u < 0.85) g.dot(Math.sin(u * TAU * 2 + k) * R * 0.9, R * 1.2 - u * R * 2.2, alpha(k % 2 ? T[0] : T[1], 1 - u));
    }
    s.glow = [T[1], 1.6];
};

const paintNote = (s) => {
    const { g, T, R, a } = s;
    const heads = [[-R * 0.62, R * 0.72 + Math.sin(a) * 1.2], [R * 0.58, R * 0.42 + Math.sin(a + 1.6) * 1.2]];
    const stems = heads.map(([x, y]) => [[x + R * 0.36, y - 0.5], [x + R * 0.36, y - R * 1.55]]);
    for (const [hx, hy] of heads) {
        g.paintBox(hx, hy, R * 0.55, R * 0.45, (x, y) => {
            const [u, v] = rotate(x - hx, y - hy, 0.42);
            const e = sq(u / (R * 0.44)) + sq(v / (R * 0.3));
            if (e > 1) return null;
            if (e > 0.62) return u + v > 0 ? T[3] : T[2];
            return Math.hypot(u + R * 0.12, v + R * 0.08) < R * 0.14 ? WHITE : T[1];
        });
    }
    const [[, aTop], [, bTop]] = stems.map(([, top]) => top);
    for (const [from, to] of stems) g.paintBox(from[0], (from[1] + to[1]) / 2, 1.5, R, (x, y) => (distToSegment(x, y, from, to) <= 0.7 ? T[2] : null));
    const x0 = stems[0][1][0] - 0.5;
    const x1 = stems[1][1][0] + 0.5;
    const beamY = (x) => aTop + (bTop - aTop) * (x - x0) / (x1 - x0);
    g.paintBox((x0 + x1) / 2, (aTop + bTop) / 2 + 3, (x1 - x0) / 2 + 1, R * 0.5 + 4, (x, y) => {
        if (x < x0 || x > x1) return null;
        const dy = y - beamY(x);
        if (dy >= -0.5 && dy <= 2.1) return dy < 0.5 ? T[1] : T[2];
        if (dy >= 3.4 && dy <= 4.6) return T[3];
        return null;
    });
    for (let k = 0; k < 2; k += 1) {
        const u = frac(s.f + k / 2 + 0.1);
        if (u > 0.85) continue;
        const r = R * (0.5 + 0.9 * u);
        g.paintBox(heads[0][0], heads[0][1], r + 1, r + 1, (x, y) => {
            const d = Math.hypot(x - heads[0][0], y - heads[0][1]);
            if (Math.abs(d - r) > 0.55) return null;
            return angDist(Math.atan2(y - heads[0][1], x - heads[0][0]), Math.PI) < 0.6 ? alpha(T[1], 1 - u) : null;
        });
    }
    [[R * 1.1, -R * 1.0], [-R * 1.0, -R * 0.6], [R * 1.25, R * 1.1]].forEach(([x, y], k) => {
        const tw = Math.sin(a * 2 + k * 2.2);
        if (tw > 0.3) g.cross(x, y, T[0], 1);
        else if (tw > -0.4) g.dot(x, y, T[1]);
    });
    s.glow = [T[1], 1.8];
};

const paintTesla = (s) => {
    const { g, T, R, a } = s;
    const gr = R;
    const cy = -R * 0.18;
    const top = cy + gr - 1;
    const bot = cy + gr + R * 0.6;
    g.paintBox(0, (top + bot) / 2, R * 0.8, (bot - top) / 2 + 1, (x, y) => {
        if (y < top || y > bot) return null;
        const w = R * (0.35 + 0.35 * (y - top) / (bot - top));
        if (Math.abs(x) > w) return null;
        if (y < top + 1.2) return T[2];
        return x < -w * 0.35 ? mix(T[3], T[2], 0.4) : T[3];
    });
    g.paintBox(0, cy, gr + 1, gr + 1, (x, y) => {
        const d = Math.hypot(x, y - cy);
        if (d > gr) return null;
        if (d > gr - 1.1) return alpha(mix(T[0], WHITE, 0.5), 0.9);
        return alpha(T[3], 0.55);
    });
    for (let k = 0; k < 5; k += 1) {
        const th = k * TAU / 5 + 0.5 * Math.sin(a + k * 1.7) + a * s.dir;
        const end = polar(th, gr - 1.2);
        let prev = [0, cy];
        for (let i = 1; i <= 6; i += 1) {
            const t = i / 6;
            const jitter = i < 6 ? Math.sin(i * 2.3 + a * 3 + k * 1.9) * 1.7 : 0;
            const next = [end[0] * t - Math.sin(th) * jitter, cy + end[1] * t + Math.cos(th) * jitter];
            g.line(prev[0], prev[1], next[0], next[1], k % 2 ? T[0] : mix(T[0], WHITE, 0.5));
            prev = next;
        }
        g.dot(prev[0], prev[1], WHITE);
    }
    g.disc(0, cy, R * 0.24, T[0]);
    g.disc(0, cy, R * 0.12, WHITE);
    g.dot(-gr * 0.55, cy - gr * 0.55, WHITE);
    g.dot(-gr * 0.68, cy - gr * 0.35, mix(T[0], WHITE, 0.6));
    s.glow = [T[1], 2.3];
};

// --- Spirits & nature ----------------------------------------------------------------
const paintGhost = (s) => {
    const { g, T, R, a } = s;
    const bob = Math.sin(a) * 1.3;
    const hr = R * 0.95;
    const cy = -R * 0.2 + bob;
    const body = mix(T[0], WHITE, 0.15);
    const shade = mix(T[0], T[1], 0.55);
    const inside = (x, y) => {
        if (Math.abs(x) > hr) return false;
        if (Math.hypot(x, y - cy) <= hr) return true;
        return y >= cy && y <= cy + R * 1.25 + 1.5 * Math.sin(x * 0.7 + a * 2);
    };
    g.paintBox(0, bob + R * 0.2, hr + 2, R * 1.55, (x, y) => {
        if (!inside(x, y)) return null;
        if (!inside(x, y + 1.6)) return T[2];
        if (!inside(x - 1.2, y - 1.2)) return WHITE;
        if (x > hr * 0.45) return shade;
        return body;
    });
    for (const side of [-1, 1]) {
        g.disc(side * (hr + 0.4), cy + R * 0.6 + Math.sin(a * 2 + side) * 1.2, 1.5, shade);
        g.ellipse(side * R * 0.34 - R * 0.05, cy - R * 0.05, R * 0.15, R * 0.25, T[4]);
        g.dot(side * R * 0.34 - R * 0.1, cy - R * 0.15, WHITE);
    }
    g.ellipse(-R * 0.02, cy + R * 0.42, R * (0.1 + 0.05 * Math.sin(a * 2)), R * 0.13, T[4]);
    for (let k = 0; k < 3; k += 1) {
        const u = frac(s.f + k / 3 + 0.08);
        if (u < 0.8) g.dot((k - 1) * R * 0.55 + Math.sin(u * TAU + k) * 1.2, cy + R * 1.4 + u * R * 0.5, alpha(T[1], 1 - u));
    }
    s.glow = [T[1], 2];
};

const paintButterfly = (s) => {
    const { g, T, R, a } = s;
    const flap = 0.3 + 0.7 * Math.abs(Math.cos(a * 2));
    const ox = Math.sin(a) * 1.4;
    const oy = Math.sin(a * 2) * 1.1;
    const upper = [R * 0.78, -R * 0.42, R * 0.82, R * 0.66, -0.5];
    const lower = [R * 0.55, R * 0.55, R * 0.55, R * 0.48, 0.45];
    const wing = ([cx, cy, rx, ry, rot], wx, wy) => {
        const [u, v] = rotate(wx - cx, wy - cy, -rot);
        return sq(u / rx) + sq(v / ry);
    };
    g.paintBox(ox, oy, R * 1.75, R * 1.3, (x, y) => {
        const lx = x - ox;
        const ly = y - oy;
        const ax = Math.abs(lx);
        if (ax <= 0.9 && ly > -R * 0.75 && ly < R * 0.85) return ly < -R * 0.45 ? T[4] : T[3];
        const wx = ax / flap;
        const eu = wing(upper, wx, ly);
        const el = wing(lower, wx, ly);
        const e = Math.min(eu, el);
        if (e > 1) return null;
        if (e > 0.76) return frac((Math.atan2(ly, wx) + 3) * 3.2) < 0.25 ? T[0] : T[3];
        const spot = eu <= 1 ? Math.hypot(wx - R * 0.95, ly + R * 0.55) : Math.hypot(wx - R * 0.6, ly - R * 0.62);
        if (spot < R * 0.16) return WHITE;
        if (spot < R * 0.3) return T[0];
        if (e < 0.32) return T[2];
        return eu <= 1 ? T[1] : mix(T[1], T[2], 0.4);
    });
    for (const side of [-1, 1]) {
        g.line(ox + side * 0.5, oy - R * 0.75, ox + side * R * 0.45, oy - R * 1.25, T[3]);
        g.dot(ox + side * R * 0.45, oy - R * 1.25, T[0]);
    }
    for (let k = 0; k < 3; k += 1) {
        const u = frac(s.f + k / 3 + 0.1);
        if (u < 0.85) g.dot(ox + Math.sin(u * TAU + k * 2) * 2, oy + R * 0.7 + u * R * 0.75, alpha(k % 2 ? T[0] : mix(T[0], WHITE, 0.5), 1 - u));
    }
    s.glow = [T[1], 1.8];
};

const paintMushroom = (s) => {
    const { g, T, R, a } = s;
    const squash = 1 + 0.06 * Math.sin(a * 2);
    const capRx = R * 1.25 * squash;
    const capH = R * 0.95 / squash;
    const capY = -R * 0.05 + (squash - 1) * R * 0.8;
    const stemBot = R * 1.15;
    const stem = mix(T[0], WHITE, 0.45);
    const stemShade = mix(T[0], T[1], 0.5);
    g.paintBox(0, (capY + stemBot) / 2, R * 0.6, R * 0.8, (x, y) => {
        if (y < capY || y > stemBot) return null;
        const t = (y - capY) / (stemBot - capY);
        const w = R * (0.34 + 0.12 * t * t);
        if (Math.abs(x) > w) return null;
        return x > w * 0.35 ? stemShade : stem;
    });
    g.ellipse(0, capY + 0.4, capRx * 0.82, 1.6, T[3]);
    const spots = [
        [-capRx * 0.45, capY - capH * 0.55, R * 0.17], [capRx * 0.25, capY - capH * 0.75, R * 0.2],
        [capRx * 0.62, capY - capH * 0.32, R * 0.13], [-capRx * 0.05, capY - capH * 0.28, R * 0.11]
    ];
    const spotColor = mix(T[0], WHITE, 0.6);
    g.paintBox(0, capY - capH / 2, capRx + 1, capH / 2 + 2, (x, y) => {
        if (y > capY + 0.6) return null;
        const e = sq(x / capRx) + sq((y - capY) / capH);
        if (e > 1) return null;
        for (const [sx, sy, sr] of spots) if (Math.hypot(x - sx, y - sy) < sr) return spotColor;
        if (e > 0.82) return y > capY - 1.5 ? T[3] : T[2];
        if (Math.hypot(x + capRx * 0.35, y - capY + capH * 0.62) < capRx * 0.38) return mix(T[1], T[0], 0.5);
        return y > capY - capH * 0.3 ? T[2] : T[1];
    });
    for (let k = 0; k < 5; k += 1) {
        const u = frac(s.f + k / 5 + 0.07);
        if (u > 0.85) continue;
        const x = (k - 2) * R * 0.42 + Math.sin(u * TAU + k) * 1.3;
        const y = capY - capH - u * R * 0.9;
        if (u > 0.25 && u < 0.6) g.diamond(x, y, alpha(T[0], 0.9), 1);
        else g.dot(x, y, T[1]);
    }
    for (const side of [-1, 1]) {
        g.line(side * R * 0.55, stemBot, side * R * 0.75, stemBot - 2.5, T[3]);
        g.line(side * R * 0.7, stemBot, side * R * 1.0, stemBot - 1.6, T[3]);
    }
    s.glow = [T[1], 1.8];
};

const paintLotus = (s) => {
    const { g, T, R, a } = s;
    const open = 0.9 + 0.1 * Math.sin(a);
    const bx = 0;
    const by = R * 0.42;
    const petal = (dir, len, wid) => (x, y) => {
        const [u, v] = rotate(x - bx, y - by, -dir);
        if (u < 0 || u > len) return -1;
        const w = wid * Math.sin(Math.PI * (u / len)) ** 0.7;
        return Math.abs(v) <= w ? (Math.abs(v) > w - 1 ? 2 : u / len) : -1;
    };
    const up = -Math.PI / 2;
    const back = [-1.1, -0.55, 0, 0.55, 1.1].map((k) => petal(up + k * open, R * 1.25, R * 0.32));
    const front = [-0.75, 0.75, 0].map((k) => petal(up + k * open, R * (k ? 0.95 : 0.82), R * 0.38));
    g.paintBox(0, R * 0.85, R * 1.5, R * 0.45, (x, y) => {
        const e = sq(x / (R * 1.4)) + sq((y - R * 0.85) / (R * 0.38));
        if (e > 1) return null;
        if (angDist(Math.atan2(y - R * 0.85, x), 0.5) < 0.18 && e > 0.25) return null;
        if (e > 0.75) return T[4];
        return y < R * 0.78 ? mix(T[3], T[2], 0.3) : T[3];
    });
    g.paintBox(0, by - R * 0.6, R * 1.45, R * 1.05, (x, y) => {
        for (const test of front) {
            const t = test(x, y);
            if (t >= 0) return t === 2 ? T[2] : t > 0.7 ? T[1] : mix(T[0], WHITE, 0.25);
        }
        for (const test of back) {
            const t = test(x, y);
            if (t >= 0) return t === 2 ? T[3] : t > 0.75 ? T[1] : T[2];
        }
        return null;
    });
    g.disc(bx, by - R * 0.15, 1.3, WHITE);
    for (let k = 0; k < 3; k += 1) {
        const u = frac(s.f + k / 3 + 0.12);
        if (u < 0.85) g.dot((k - 1) * R * 0.75 + Math.sin(u * TAU + k) * 1.4, by - R * 0.5 - u * R * 1.0, alpha(k % 2 ? T[0] : mix(T[0], WHITE, 0.5), 1 - u * 0.8));
    }
    s.glow = [T[1], 2];
};

const paintSpore = (s) => {
    const { g, T, R, a, rng } = s;
    const cy = -R * 0.22;
    const sway = Math.sin(a) * 0.12;
    for (let t = 0; t <= 1.001; t += 0.05) {
        g.dot(Math.sin(t * 2.2) * R * 0.18 * (1 - t) + sway * R * 0.6 * (1 - t), cy + R * 0.3 + t * R * 1.15, T[3]);
    }
    const tips = [];
    for (let k = 0; k < 16; k += 1) {
        const th = k * TAU / 16 + sway + rng() * 0.12;
        const tip = polar(th, R * (0.95 + 0.12 * rng()));
        tip[1] += cy;
        tips.push(tip);
        g.line(0, cy, tip[0], tip[1], alpha(T[1], 0.8));
        g.dot(tip[0], tip[1], T[0]);
        const side = polar(th + Math.PI / 2, 1);
        g.dot(tip[0] + side[0], tip[1] + side[1], alpha(T[0], 0.7));
        g.dot(tip[0] - side[0], tip[1] - side[1], alpha(T[0], 0.7));
    }
    g.disc(0, cy, R * 0.3, T[2]);
    g.disc(-R * 0.08, cy - R * 0.08, R * 0.14, T[1]);
    for (let k = 0; k < 3; k += 1) {
        const u = frac(s.f + k / 3 + 0.12);
        if (u > 0.85) continue;
        const [tx, ty] = tips[(k * 5 + 2) % 16];
        const x = tx + u * R * 1.0;
        const y = ty - u * R * 0.8 + Math.sin(u * TAU * 2 + k) * 1.4;
        g.dot(x, y, T[0]);
        g.dot(x - 1, y - 1, alpha(T[0], 0.75));
        g.dot(x + 1, y - 1, alpha(T[0], 0.75));
    }
    s.glow = [T[1], 1.7];
};

const paintPoison = (s) => {
    const { g, T, R, a } = s;
    const blobs = [
        [0, -R * 0.35, R * 0.62], [-R * 0.62, -R * 0.05, R * 0.5], [R * 0.62, -R * 0.02, R * 0.52],
        [-R * 0.3, R * 0.38, R * 0.55], [R * 0.32, R * 0.4, R * 0.55], [0, R * 0.05, R * 0.6]
    ].map(([x, y, r], k) => [x + Math.sin(a + k * 1.3) * 0.8, y + Math.cos(a + k * 2.1) * 0.7, r * (1 + 0.08 * Math.sin(a * 2 + k))]);
    const inside = (x, y) => blobs.some(([bx, by, r]) => Math.hypot(x - bx, y - by) <= r);
    g.paintBox(0, 0, R * 1.4, R * 1.3, (x, y) => {
        if (!inside(x, y)) return null;
        if (!inside(x - 1, y - 1.3)) return T[0];
        if (!inside(x + 1, y + 1.3)) return T[3];
        return y > R * 0.3 ? T[2] : T[1];
    });
    [[-R * 0.4, -R * 0.62], [R * 0.25, -R * 0.85], [R * 0.6, -R * 0.4]].forEach(([x, y], k) => {
        const u = frac(s.f * 2 + k / 3 + 0.05);
        if (u < 0.75) g.ringOutline(x, y, 0.8 + u * 1.8, 0.8 + u * 1.8, mix(T[0], WHITE, 0.3), 1);
        else {
            const spread = (u - 0.75) * 10;
            for (let d = 0; d < 4; d += 1) {
                const p = polar(d * Math.PI / 2 + Math.PI / 4, spread);
                g.dot(x + p[0], y + p[1], alpha(T[0], 1 - (u - 0.75) * 3));
            }
        }
    });
    for (let k = 0; k < 2; k += 1) {
        const u = frac(s.f + k / 2 + 0.3);
        if (u < 0.85) g.disc((k ? 1 : -1) * R * 0.35, R * 0.85 + u * R * 0.6, 1.2 * (1 - u * 0.5), T[2]);
    }
    s.glow = [T[1], 2.2];
};

const paintGeyser = (s) => {
    const { g, T, R, a } = s;
    const ground = R * 1.05;
    const top = -R * (0.85 + 0.3 * (0.5 - 0.5 * Math.cos(a * 2)));
    g.paintBox(0, ground + 0.5, R * 1.2, R * 0.35, (x, y) => {
        const e = sq(x / (R * 1.15)) + sq((y - ground - 0.5) / (R * 0.3));
        if (e > 1) return null;
        if (sq(x / (R * 0.45)) + sq((y - ground) / (R * 0.12)) <= 1) return T[0];
        return e > 0.6 ? T[4] : T[3];
    });
    g.paintBox(0, (top + ground) / 2, R * 0.8, (ground - top) / 2 + 1, (x, y) => {
        if (y < top || y > ground) return null;
        const t = (y - top) / (ground - top);
        const w = R * (0.26 + 0.14 * t) + 0.8 * Math.sin(y * 0.55 - a * 3);
        if (Math.abs(x) > w) return null;
        if (Math.abs(x) > w - 1.1) return T[2];
        if (frac(y / 3.2 + s.f * 3) < 0.3) return mix(T[0], WHITE, 0.4);
        return x < 0 ? T[0] : T[1];
    });
    for (let k = 0; k < 5; k += 1) {
        const p = polar(-Math.PI / 2 + (k - 2) * 0.6, R * 0.32);
        const r = R * (0.22 + 0.05 * Math.sin(a * 2 + k));
        g.disc(p[0], top + p[1] + R * 0.12, r, k % 2 ? T[1] : T[0]);
    }
    g.dot(-R * 0.1, top - R * 0.12, WHITE);
    for (let k = 0; k < 6; k += 1) {
        const u = frac(s.f + k / 6 + 0.04);
        if (u > 0.9) continue;
        const side = k % 2 ? 1 : -1;
        const x = side * (R * 0.3 + u * R * 0.95);
        const y = top + R * 0.3 - R * 0.9 * u + R * 2.1 * u * u;
        if (y < ground) g.disc(x, y, u < 0.5 ? 1 : 0.6, k % 3 ? T[0] : T[1]);
    }
    s.glow = [T[1], 2];
};

const paintVines = (s) => {
    const { g, T, R, a } = s;
    const rot = a * s.dir;
    const pts = [];
    for (let i = 0; i <= 36; i += 1) {
        const t = i / 36;
        const r = R * (0.18 + 1.05 * t);
        const th = t * TAU * 1.35 + rot;
        pts.push([Math.cos(th) * r, Math.sin(th) * r, t, th]);
    }
    g.paintBox(0, 0, R * 1.3, R * 1.3, (x, y) => {
        let best = 99;
        let bestT = 0;
        for (let i = 0; i < pts.length - 1; i += 1) {
            const d = distToSegment(x, y, pts[i], pts[i + 1]);
            if (d < best) { best = d; bestT = pts[i][2]; }
        }
        const thick = 1.9 - bestT * 0.9;
        if (best > thick) return null;
        return best > thick - 0.8 ? T[3] : T[2];
    });
    [7, 13, 19, 25, 31].forEach((index, k) => {
        const [px, py, , th] = pts[index];
        const side = k % 2 ? 1 : -1;
        const dir = th + side * (Math.PI / 2) + Math.sin(a * 2 + k) * 0.2;
        const len = R * 0.42;
        const leaf = polar(dir, len * 0.55);
        g.paintBox(px + leaf[0], py + leaf[1], len * 0.6, len * 0.6, (x, y) => {
            const [u, v] = rotate(x - px, y - py, -dir);
            if (u < 0 || u > len) return null;
            const w = R * 0.18 * Math.sin(Math.PI * u / len);
            if (Math.abs(v) > w) return null;
            if (Math.abs(v) < 0.45) return T[2];
            return v < 0 ? T[0] : T[1];
        });
        const thorn = polar(th - side * (Math.PI / 2), 2);
        g.dot(px + thorn[0], py + thorn[1], T[0]);
    });
    const [ex, ey] = pts[36];
    const bloom = 0.5 + 0.5 * Math.sin(a);
    for (let k = 0; k < 4; k += 1) {
        const p = polar(k * Math.PI / 2 + Math.PI / 4, 1 + bloom * 1.2);
        g.dot(ex + p[0], ey + p[1], T[1]);
    }
    g.disc(ex, ey, 1.2 + bloom * 0.6, mix(T[0], WHITE, 0.3));
    s.glow = [T[2], 1.6];
};

const paintFireRing = (s) => {
    const { g, T, R, a } = s;
    const rx = R;
    const ry = R * 0.42;
    const cy = R * 0.45;
    const count = 9;
    const tongue = (k, back) => {
        const th = k * TAU / count + a * s.dir;
        const sinT = Math.sin(th);
        if ((sinT < 0) !== back) return;
        const bx = Math.cos(th) * rx;
        const by = cy + sinT * ry;
        const h = R * (0.55 + 0.25 * Math.sin(a * 2 + k * 1.9)) * (back ? 0.85 : 1);
        const w = R * 0.22 + 0.5;
        g.paintBox(bx, by - h / 2, w + 2, h / 2 + 2, (x, y) => {
            const t = (by - y) / h;
            if (t < -0.15 || t > 1) return null;
            const half = w * (t < 0 ? Math.sqrt(Math.max(0, 1 - sq(t / 0.15))) : (1 - t) ** 0.8);
            const dx = x - bx - Math.sin(a + k + t * 2.5) * 1.2 * t;
            if (Math.abs(dx) > half) return null;
            if (Math.abs(dx) < half * 0.42 && t < 0.55) return back ? T[1] : T[0];
            return t > 0.6 ? T[2] : T[1];
        });
    };
    for (let k = 0; k < count; k += 1) tongue(k, true);
    g.ringOutline(0, cy, rx, ry, mix(T[1], T[2], 0.5), 1.6);
    for (let k = 0; k < count; k += 1) tongue(k, false);
    for (let k = 0; k < 4; k += 1) {
        const u = frac(s.f + k / 4 + 0.09);
        if (u < 0.85) g.dot((k - 1.5) * R * 0.55 + Math.sin(u * TAU + k) * 1.3, cy - R * 0.6 - u * R * 0.9, u < 0.5 ? T[0] : T[1]);
    }
    s.glow = [T[2], 2.4];
};

const paintRainbow = (s) => {
    const { g, T, R, a } = s;
    const cy = R * 0.5;
    const bands = [T[0], T[1], T[2], T[3]];
    const r0 = R * 0.62;
    const r1 = R * 1.38;
    const shimmer = -Math.PI / 2 + 1.1 * Math.sin(a);
    g.paintBox(0, cy - r1 / 2, r1 + 1, r1 / 2 + 1, (x, y) => {
        if (y > cy) return null;
        const d = Math.hypot(x, y - cy);
        if (d < r0 || d > r1) return null;
        const color = bands[Math.min(3, Math.floor((r1 - d) / (r1 - r0) * 4))];
        return angDist(Math.atan2(y - cy, x), shimmer) < 0.16 ? mix(color, WHITE, 0.5) : color;
    });
    const cloud = mix(T[0], WHITE, 0.7);
    const cloudShade = mix(T[0], T[1], 0.4);
    for (const side of [-1, 1]) {
        const cx = side * (r0 + r1) / 2;
        const bob = Math.sin(a + side) * 0.9;
        const puffs = [[cx, cy + bob, R * 0.34], [cx - side * R * 0.32, cy + 1 + bob, R * 0.25], [cx + side * R * 0.3, cy + 1.5 + bob, R * 0.22]];
        g.paintBox(cx, cy + bob, R * 0.75, R * 0.45, (x, y) => {
            let hit = false;
            for (const [px, py, pr] of puffs) if (Math.hypot(x - px, y - py) <= pr) hit = true;
            if (!hit) return null;
            return y > cy + bob + R * 0.12 ? cloudShade : cloud;
        });
    }
    [[-R * 0.9, -R * 0.85], [R * 0.2, -R * 1.25], [R * 1.05, -R * 0.55], [-R * 0.25, -R * 0.35]].forEach(([x, y], k) => {
        const tw = Math.sin(a * 2 + k * 1.9);
        if (tw > 0.35) g.cross(x, y + cy * 0.2, WHITE, 1);
        else if (tw > -0.3) g.dot(x, y + cy * 0.2, T[0]);
    });
    s.glow = [T[1], 1.8];
};

registerSprites([
    { label: 'Sprite relics & tools', motifs: {
        fxPotion: 'Potion flask', fxBomb: 'Fuse bomb', fxShuriken: 'Shuriken', fxArrow: 'Spirit arrow',
        fxHourglass: 'Hourglass', fxLantern: 'Lantern', fxGear: 'Clockwork gears', fxFeather: 'Feather',
        fxNote: 'Music notes', fxTesla: 'Tesla globe'
    } },
    { label: 'Sprite spirits & nature', motifs: {
        fxGhost: 'Ghost', fxButterfly: 'Butterfly', fxMushroom: 'Mushroom', fxLotus: 'Lotus',
        fxSpore: 'Dandelion spores', fxPoison: 'Poison cloud', fxGeyser: 'Geyser', fxVines: 'Thorn vines',
        fxFireRing: 'Fire ring', fxRainbow: 'Rainbow'
    } }
], {
    fxPotion: paintPotion, fxBomb: paintBomb, fxShuriken: paintShuriken, fxArrow: paintArrow,
    fxHourglass: paintHourglass, fxLantern: paintLantern, fxGear: paintGear, fxFeather: paintFeather,
    fxNote: paintNote, fxTesla: paintTesla,
    fxGhost: paintGhost, fxButterfly: paintButterfly, fxMushroom: paintMushroom, fxLotus: paintLotus,
    fxSpore: paintSpore, fxPoison: paintPoison, fxGeyser: paintGeyser, fxVines: paintVines,
    fxFireRing: paintFireRing, fxRainbow: paintRainbow
});
