// Paired alternating measurement of per-pass GPU cost (__G.render.gpu.setSkip and gpuMs.span.p50).
// Method: docs/performance-roadmap.md.
// Needs local Chrome (Playwright channel: 'chrome') and a running server.
//
//   node scripts/pass-costs.mjs                                   # default coarse groups, 6 pairs, DPR 1, local 5174
//   node scripts/pass-costs.mjs --url http://127.0.0.1:4173/ --pairs 6 --group coarse
//   node scripts/pass-costs.mjs --group fine --scenes yard,quay
//   node scripts/pass-costs.mjs --group custom:world,viewmodel    # custom skip set
import { chromium } from '@playwright/test';

const ALL_SCENE = ['shadow', 'reflection', 'sky', 'world', 'viewmodel'];
const ALL_POST = [
  'depthHalf',
  'ssao',
  'volumetric',
  'localLum',
  'bloom',
  'streak',
  'motion',
  'composite',
  'grade',
  'final',
];

const COARSE_GROUPS = [
  ['scene', ALL_SCENE],
  ['post', ALL_POST],
  ['all', [...ALL_SCENE, ...ALL_POST]],
];

const FINE_GROUPS = [
  ['world', ['world']],
  ['viewmodel', ['viewmodel']],
  ['reflection', ['reflection']],
  ['shadow', ['shadow']],
  ['sky', ['sky']],
  ['ssao', ['ssao']],
  ['volumetric', ['volumetric']],
  ['bloom', ['bloom']],
  ['streak', ['streak']],
  ['motion', ['motion']],
  ['localLum', ['localLum']],
  ['grade', ['grade']],
];

const ALL_SCENES = {
  yard: null,
  shedW: [-2, 0, -19.5, Math.PI / 2],
  shedE: [-2, 0, -19.5, -Math.PI / 2],
  quay: [26, 0, 8, -Math.PI / 2],
  stacks: [-34, 0, 44, -Math.PI / 2],
};

const args = process.argv.slice(2);
const opt = {
  url: 'http://127.0.0.1:5174/',
  pairs: 6,
  dpr: 1,
  settleMs: 2500,
  group: 'coarse',
  scenes: ['yard', 'shedE', 'quay'],
};

for (let i = 0; i < args.length; i += 1) {
  const a = args[i];
  if (a === '--url') opt.url = args[++i];
  else if (a === '--pairs') opt.pairs = Number(args[++i]);
  else if (a === '--dpr') opt.dpr = Number(args[++i]);
  else if (a === '--settle-ms') opt.settleMs = Number(args[++i]);
  else if (a === '--group') opt.group = args[++i];
  else if (a === '--scenes') opt.scenes = args[++i].split(',').filter(Boolean);
  else {
    console.error(`unknown argument ${a}`);
    process.exit(2);
  }
}

let groups;
if (opt.group === 'coarse') groups = COARSE_GROUPS;
else if (opt.group === 'fine') groups = FINE_GROUPS;
else if (opt.group.startsWith('custom:')) {
  const list = opt.group.slice('custom:'.length).split(',').filter(Boolean);
  groups = [[list.join('+'), list]];
} else {
  console.error(`unknown --group ${opt.group} (expected coarse | fine | custom:a,b)`);
  process.exit(2);
}

const withParam = (url, kv) => url + (url.includes('?') ? '&' : '?') + kv;
const median = (xs) => {
  const s = xs.filter(Number.isFinite).sort((a, b) => a - b);
  return s.length ? s[Math.floor(s.length / 2)] : NaN;
};
const fmt = (x) => (Number.isFinite(x) ? x.toFixed(2) : '—');

const viewport = opt.dpr > 1 ? { width: 1440, height: 900 } : { width: 1280, height: 720 };
const launchArgs = ['--enable-unsafe-webgpu', '--enable-webgpu-developer-features'];

const browser = await chromium.launch({ channel: 'chrome', headless: true, args: launchArgs });
try {
  const page = await browser.newPage({ viewport, deviceScaleFactor: opt.dpr });
  await page.goto(withParam(withParam(opt.url, 'noaudio=1'), 'dynres=0'), {
    waitUntil: 'domcontentloaded',
  });
  await page.waitForFunction(
    () => /done/.test(document.querySelector('#boot')?.className ?? ''),
    null,
    { timeout: 60_000 },
  );
  await page.locator('[data-act="deploy"]').click();
  await page.waitForTimeout(3000);

  const measureSpan = async (skip) => {
    await page.evaluate((s) => {
      window.__G.enemies?.clear?.();
      window.__G.render.gpu.setSkip(s);
    }, skip);
    await page.waitForTimeout(opt.settleMs);
    return page.evaluate(() => window.__stats?.()?.gpuMs?.span?.p50 ?? NaN);
  };

  /** @type {Record<string, Record<string, { saved: number[]; fulls: number[] }>>} */
  const table = {};
  for (const scene of opt.scenes) {
    const pose = ALL_SCENES[scene];
    if (pose === undefined) {
      console.error(`unknown scene ${scene}`);
      process.exit(2);
    }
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
    await page.waitForTimeout(1000);
    table[scene] = {};
    for (const [label, skipNames] of groups) {
      const saved = [];
      const fulls = [];
      for (let i = 0; i < opt.pairs; i += 1) {
        const order = i % 2 ? [skipNames, []] : [[], skipNames];
        const r = {};
        for (const s of order) {
          r[s.length ? 'skip' : 'full'] = await measureSpan(s);
        }
        fulls.push(r.full);
        saved.push(r.full - r.skip);
      }
      table[scene][label] = { saved, fulls };
    }
  }

  console.log(
    `pass-costs · url ${opt.url} · pairs ${opt.pairs} · DPR ${opt.dpr} · settle ${opt.settleMs}ms · median saved ms [min–max]`,
  );
  for (const scene of opt.scenes) {
    const allFulls = Object.values(table[scene]).flatMap((g) => g.fulls);
    console.log(`\n${scene} (full frame median ${fmt(median(allFulls))} ms)`);
    for (const [label] of groups) {
      const { saved } = table[scene][label];
      const ok = saved.filter(Number.isFinite);
      const range = ok.length > 1 ? ` [${fmt(Math.min(...ok))} – ${fmt(Math.max(...ok))}]` : '';
      console.log(`  ${label.padEnd(14)} ${fmt(median(saved))} ms${range}`);
    }
  }
} finally {
  await browser.close();
}
