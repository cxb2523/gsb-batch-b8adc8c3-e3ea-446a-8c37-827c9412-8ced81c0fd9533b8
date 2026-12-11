// Alternating benchmarks: each round runs every variant at fixed poses for 2s rAF, median across rounds; also __stats CPU splits and command counts.
// Method: docs/performance-roadmap.md. Needs local Chrome (Playwright channel: 'chrome') and a running server.
//
//   node scripts/bench.mjs                                    # local dev (5174), 3 rounds, DPR 1
//   node scripts/bench.mjs --uncapped --rounds 5 --dpr 2
//   node scripts/bench.mjs --variant ours=http://127.0.0.1:5174/?dynres=0 --variant live=https://cordon.chaxus.com/
//   node scripts/bench.mjs --variant nomsaa=http://127.0.0.1:5174/@0  # @n: set MSAA to n after deploy
//   node scripts/bench.mjs --walk                             # camera walks forward at 4 m/s while measuring
import { chromium } from '@playwright/test';

const args = process.argv.slice(2);
const opt = { rounds: 3, dpr: 1, uncapped: false, walk: false, variants: [] };
for (let i = 0; i < args.length; i += 1) {
  const a = args[i];
  if (a === '--rounds') opt.rounds = Number(args[++i]);
  else if (a === '--dpr') opt.dpr = Number(args[++i]);
  else if (a === '--uncapped') opt.uncapped = true;
  else if (a === '--walk') opt.walk = true;
  else if (a === '--variant') {
    const [name, rest] = args[++i].split(/=(.*)/s);
    const m = /^(.*)@(\d+)$/.exec(rest);
    opt.variants.push({ name, url: m ? m[1] : rest, msaa: m ? Number(m[2]) : null });
  } else {
    console.error(`unknown argument ${a}`);
    process.exit(2);
  }
}
if (!opt.variants.length)
  opt.variants.push({ name: 'local', url: 'http://127.0.0.1:5174/', msaa: null });

const withParam = (url, kv) => url + (url.includes('?') ? '&' : '?') + kv;
const scenes = [
  ['yard', null],
  ['shedW', [-2, 0, -19.5, Math.PI / 2]],
  ['shedE', [-2, 0, -19.5, -Math.PI / 2]],
  ['quay', [26, 0, 8, -Math.PI / 2]],
  // Container yard aisle on the north side, facing east (world/levels/berth4-north.ts)
  ['stacks', [-34, 0, 44, -Math.PI / 2]],
];
// developer features: disable 100 µs timestamp-query quantization (gpu/gpu-timer.ts)
const launchArgs = ['--enable-unsafe-webgpu', '--enable-webgpu-developer-features'];
if (opt.uncapped) launchArgs.push('--disable-gpu-vsync', '--disable-frame-rate-limit');
const viewport = opt.dpr > 1 ? { width: 1440, height: 900 } : { width: 1280, height: 720 };

const results = {};
const push = (variant, key, value) => ((results[variant] ??= {})[key] ??= []).push(value);

for (let round = 0; round < opt.rounds; round += 1) {
  for (const v of opt.variants) {
    const browser = await chromium.launch({ channel: 'chrome', headless: true, args: launchArgs });
    try {
      const page = await browser.newPage({ viewport, deviceScaleFactor: opt.dpr });
      const started = Date.now();
      await page.goto(withParam(v.url, 'noaudio=1'), { waitUntil: 'domcontentloaded' });
      await page.waitForFunction(
        () => /done/.test(document.querySelector('#boot')?.className ?? ''),
        null,
        {
          timeout: 60_000,
        },
      );
      push(v.name, 'boot s', (Date.now() - started) / 1000);
      await page.locator('[data-act="deploy"]').click();
      if (v.msaa !== null) {
        await page.evaluate(
          (m) => window.__G.render.setQuality({ ...window.__G.quality, msaa: m }),
          v.msaa,
        );
      }
      await page.waitForTimeout(3500);
      for (const [scene, pose] of scenes) {
        if (pose) {
          await page.evaluate((p) => {
            const pl = window.__G.player;
            pl.pos.x = p[0];
            pl.pos.y = p[1];
            pl.pos.z = p[2];
            pl.yaw = p[3];
            pl.pitch = -0.05;
          }, pose);
        }
        await page.waitForTimeout(1500);
        const before = await page.evaluate(() => window.__stats?.()?.shadowBakes ?? null);
        const { fps, frames } = await page.evaluate(
          (walk) =>
            new Promise((resolve) => {
              let n = 0;
              const t0 = performance.now();
              const pl = window.__G.player;
              const [x0, z0, yaw] = [pl.pos.x, pl.pos.z, pl.yaw];
              const tick = () => {
                n += 1;
                const t = (performance.now() - t0) / 1000;
                if (walk) {
                  // Straight line at 4 m/s along the view direction (three: forward is -Z rotated by yaw)
                  pl.pos.x = x0 - Math.sin(yaw) * 4 * t;
                  pl.pos.z = z0 - Math.cos(yaw) * 4 * t;
                }
                if (t < 2) requestAnimationFrame(tick);
                else resolve({ fps: n / t, frames: n });
              };
              requestAnimationFrame(tick);
            }),
          opt.walk,
        );
        push(v.name, `${scene} fps`, fps);
        const s = await page.evaluate(() => window.__stats?.() ?? {});
        if (before && s.shadowBakes) {
          push(v.name, `${scene} near rebakes/frame`, (s.shadowBakes[0] - before[0]) / frames);
          push(v.name, `${scene} far rebakes/frame`, (s.shadowBakes[1] - before[1]) / frames);
        }
        if (s.cpuMs) {
          push(v.name, `${scene} sim ms`, s.perf?.cpuMs?.sim ?? NaN);
          push(v.name, `${scene} extract ms`, s.cpuMs.extract);
          push(v.name, `${scene} prepare ms`, s.cpuMs.prepare);
          push(v.name, `${scene} encode ms`, s.cpuMs.encode);
          push(v.name, `${scene} acquire ms`, s.cpuMs.acquire);
          push(v.name, `${scene} submit ms`, s.cpuMs.submit);
          push(v.name, `${scene} commands`, s.commands);
          push(v.name, `${scene} pipeline changes`, s.pipelineChanges);
          push(v.name, `${scene} writeBuffers`, s.writeBuffers);
        }
        // Per-frame GPU span (timestamp queries, last 120 frames; gpu/gpu-timer.ts).
        // Per-pass numbers overlap on Apple GPU and are not additive—omitted here
        if (s.gpuMs) {
          push(v.name, `${scene} gpu p50 ms`, s.gpuMs.span.p50);
          push(v.name, `${scene} gpu p95 ms`, s.gpuMs.span.p95);
        }
      }
    } finally {
      await browser.close();
    }
  }
}

const median = (xs) => {
  const s = xs.filter(Number.isFinite).sort((a, b) => a - b);
  return s.length ? s[Math.floor(s.length / 2)] : NaN;
};
const fmt = (x) =>
  Number.isFinite(x)
    ? Math.abs(x) >= 100
      ? x.toFixed(0)
      : Math.abs(x) < 1
        ? x.toFixed(2)
        : x.toFixed(1)
    : '—';
console.log(
  `rounds ${opt.rounds} · DPR ${opt.dpr} · ${opt.uncapped ? 'uncapped' : 'vsync'}${opt.walk ? ' · walking' : ''} · median per variant [min–max of rounds]`,
);
// Print per-round min–max: if variant delta is smaller than its own spread, conclusions are unreliable
for (const [name, rows] of Object.entries(results)) {
  console.log(`\n${name}`);
  for (const [key, xs] of Object.entries(rows)) {
    const ok = xs.filter(Number.isFinite);
    const range = ok.length > 1 ? ` [${fmt(Math.min(...ok))}–${fmt(Math.max(...ok))}]` : '';
    console.log(`  ${key.padEnd(24)} ${fmt(median(xs))}${range}`);
  }
}
