// Acceptance stress probe for the three-layer jam (A1-A5 from the task spec).
//
// It runs the REAL app in a real Chromium/Chrome via Playwright and drives the public engine
// API (the same module instance main.js uses) through the exact stress sequences:
//   A1  30 rapid groove swaps (< one bar apart)            -> next-bar entry, old voice released
//   A2  20 hold-FX/pick/release rounds + 3-layer drop +    -> simultaneous release, no leftovers
//       20 Stutter taps + a Tape-stop swap
//   A3  20 rapid tempo nudges followed by a switch          -> every layer follows the BPM
//   A4  30 replaces while 120 ms renders are in flight      -> cancelled renders never write back
//   A5  50 mixed cycles                                     -> latency/memory/resource stability
//
// Two modes:
//   1. Synthetic (default): starts a local server that serves this repo unchanged but replaces
//      stems.json with a tiny deterministic 12-song manifest (the scenario suite's "Song 01".."Song 12"
//      names) and answers stem URLs with generated 44.1 kHz WAV loops (no audio assets / network
//      needed). The real engine, stretch worker and WebAudio graph all run. This is the reproducible
//      A1-A5 terminal probe; it is what `npm run stress` runs.
//   2. --url <origin>: drive an already-running server that serves the same deterministic manifest
//      contract (the embedded server's /stems.json and /stems-ogg|flac routes). To probe the live
//      catalog instead, adapt tools/stress-page.mjs's song names to the real stems.json keys.
//
// Playwright is an optional dependency:
//   npm i -D playwright-core   # then use a system Chrome via --chrome, or `npx playwright install chromium`
//   node tools/stress-probe.mjs [--chrome "C:\\Path\\chrome.exe"] [--pw-core /path/to/playwright-core]
//
// Exit code 0 = every invariant check passed; 1 = one or more checks failed; 2 = harness setup error.
import http from 'node:http';
import { stat } from 'node:fs/promises';
import { existsSync, createReadStream, writeFileSync } from 'node:fs';
import { join, normalize, extname, dirname, resolve, relative, isAbsolute } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import os from 'node:os';
import { pageProbe as stressPage } from './stress-page.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '..');
const args = process.argv.slice(2);
const argValue = (name, def = null) => { const i = args.indexOf(name); return i >= 0 && args[i + 1] ? args[i + 1] : def; };
const hasFlag = (name) => args.includes(name);
const PORT = Number(argValue('--port', process.env.STRESS_PORT || 8141));
const EXTERNAL_URL = argValue('--url', process.env.STRESS_URL || null);
const CHROME_EXE = argValue('--chrome', process.env.CHROME_EXE || null);
const PW_CORE = argValue('--pw-core', process.env.PLAYWRIGHT_CORE || null);
const REPORT_PATH = resolve(argValue('--report', join(process.cwd(), 'stress-report.json')));
const CONSOLE_PATH = resolve(argValue('--console-log', join(process.cwd(), 'stress-console.log')));

// ---------- compact deterministic manifest + generated WAV stems (synthetic mode) ----------
const SR = 44100, FRAMES = 32768, MARK = 16000, LEVEL = 20000;
function makeManifest() {
  const keys = ['C', 'G', 'D', 'A', 'E', 'F', 'Bb', 'Am', 'Em', 'Bm', 'F#m', 'Cm'];
  const bpms = [120, 124, 116, 128, 110, 122, 130, 118, 126, 112, 132, 108];
  const m = {};
  for (let i = 0; i < 12; i++) {
    const name = `Song ${String(i + 1).padStart(2, '0')}`;
    m[name] = {
      code: `T${i + 1}`, album: ['homework', 'discovery', 'ram'][i % 3], key: keys[i], bpm: bpms[i],
      stems: { groove: `g${i}`, lead: `l${i}`, texture: `t${i}` },
      oggs: { groove: `stems-ogg/${name}/groove.ogg`, lead: `stems-ogg/${name}/lead.ogg`, texture: `stems-ogg/${name}/texture.ogg` },
      flacs: { groove: `stems-flac/${name}/groove.flac`, lead: `stems-flac/${name}/lead.flac`, texture: `stems-flac/${name}/texture.flac` },
      lufs: { groove: -12, lead: -12, texture: -14 },
      frames: { groove: FRAMES, lead: FRAMES, texture: FRAMES },
      marks: { groove: [MARK, LEVEL], lead: [MARK, LEVEL], texture: [MARK, LEVEL] },
    };
  }
  return m;
}
const MANIFEST = makeManifest();
function makeWav() {
  const dataBytes = FRAMES * 2 * 2;
  const buf = Buffer.alloc(44 + dataBytes);
  buf.write('RIFF', 0, 'ascii'); buf.writeUInt32LE(36 + dataBytes, 4); buf.write('WAVE', 8, 'ascii');
  buf.write('fmt ', 12, 'ascii'); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(2, 22); buf.writeUInt32LE(SR, 24); buf.writeUInt32LE(SR * 4, 28);
  buf.writeUInt16LE(4, 32); buf.writeUInt16LE(16, 34); buf.write('data', 36, 'ascii'); buf.writeUInt32LE(dataBytes, 40);
  for (let i = 0; i < FRAMES; i++) {
    const v = Math.round(2000 * Math.sin(2 * Math.PI * 220 * i / SR) * Math.sin(2 * Math.PI * 2 * i / FRAMES));
    for (let c = 0; c < 2; c++) buf.writeInt16LE(v, 44 + (i * 2 + c) * 2);
  }
  // Mark spike, safely above the manifest's mark level threshold (int16 quantization of LEVEL
  // itself rounds just below the decoded threshold in some decoders).
  for (let c = 0; c < 2; c++) buf.writeInt16LE(32000, 44 + (MARK * 2 + c) * 2);
  return buf;
}
const WAV = makeWav();
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json', '.wav': 'audio/wav',
};
function startSyntheticServer() {
  return new Promise((resolve, reject) => {
    const server = http.createServer(async (req, res) => {
      try {
        const url = new URL(req.url, 'http://127.0.0.1');
        let p = decodeURIComponent(url.pathname);
        if (p === '/stems.json') { res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); return res.end(JSON.stringify(MANIFEST)); }
        if (/^\/stems-(ogg|flac)\//.test(p)) { res.writeHead(200, { 'Content-Type': 'audio/wav', 'Content-Length': WAV.length, 'Cache-Control': 'no-store' }); return res.end(WAV); }
        if (p.startsWith('/covers/')) { res.writeHead(404); return res.end(); }
        if (p.endsWith('/')) p += 'index.html';
        const file = normalize(join(ROOT, p));
        const rel = relative(ROOT, file);
        if (rel.startsWith('..') || isAbsolute(rel)) { res.writeHead(403); return res.end(); }
        let st;
        try { st = await stat(file); } catch { res.writeHead(404); return res.end('not found'); }
        if (st.isDirectory()) { res.writeHead(302, { Location: p + '/' }); return res.end(); }
        res.writeHead(200, { 'Content-Type': TYPES[extname(file).toLowerCase()] || 'application/octet-stream', 'Content-Length': st.size, 'Cache-Control': 'no-cache' });
        createReadStream(file).pipe(res);
      } catch (err) { res.writeHead(500); res.end(String(err)); }
    });
    server.on('error', reject);
    server.listen(PORT, '127.0.0.1', () => resolve(server));
  });
}

// ---------- Playwright loading (optional dependency) ----------
async function loadPlaywright() {
  const tries = ['playwright-core', 'playwright'];
  for (const spec of tries) { try { return await import(spec); } catch { /* not installed */ } }
  for (const p of [PW_CORE, process.env.PLAYWRIGHT_CORE_PATH].filter(Boolean)) {
    try { return await import(isAbsolute(p) ? pathToFileURL(p).href : pathToFileURL(resolve(p)).href); } catch { /* try next */ }
  }
  throw new Error('Playwright is required for the stress probe. Install it with `npm i -D playwright-core` '
    + '(and `npx playwright install chromium` if no system Chrome is given via --chrome/CHROME_EXE).');
}

const pwModule = await loadPlaywright();
const chromium = pwModule.chromium || pwModule.default?.chromium;
if (!chromium) throw new Error('Playwright loaded but no chromium export was found');
const server = EXTERNAL_URL ? null : await startSyntheticServer();
const baseUrl = EXTERNAL_URL || `http://127.0.0.1:${PORT}/`;
const consoleLines = [];
let browser;
try {
  browser = await chromium.launch({
    ...(CHROME_EXE && existsSync(CHROME_EXE) ? { executablePath: CHROME_EXE } : {}),
    headless: !hasFlag('--headed'),
    timeout: 45000,
    args: [
      '--autoplay-policy=no-user-gesture-required',
      '--use-fake-audio-device',
      '--disable-gpu',
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-background-timer-throttling',
      '--disable-renderer-backgrounding',
      '--disable-backgrounding-occluded-windows',
    ],
  });
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  page.on('console', (msg) => consoleLines.push(`[${msg.type()}] ${msg.text()}`));
  page.on('pageerror', (err) => consoleLines.push(`[pageerror] ${err.stack || err}`));

  console.log(`stress-probe: ${baseUrl}${EXTERNAL_URL ? ' (real server)' : ' (synthetic stems)'}`);
  await page.goto(baseUrl, { waitUntil: 'load', timeout: 30000 });
  await page.waitForTimeout(2500); // let main.js boot and the stage settle
  await page.keyboard.press('Shift'); // trusted activation for the AudioContext
  await page.waitForTimeout(500);

  await page.evaluate((src) => {
    window.__stress = { status: 'running', report: null, error: null };
    const fn = eval(`(${src})`); // eslint-disable-line no-eval
    Promise.resolve().then(() => fn()).then(
      (report) => { window.__stress.report = report; window.__stress.status = 'done'; },
      (err) => { window.__stress.error = String(err && err.stack || err); window.__stress.status = 'error'; },
    );
  }, stressPage.toString());

  const deadline = Date.now() + Number(argValue('--timeout-ms', 480000));
  let status = 'running';
  while (Date.now() < deadline) {
    await page.waitForTimeout(2000);
    status = await page.evaluate(() => window.__stress.status);
    if (status !== 'running') break;
    process.stdout.write('.');
  }
  console.log('');
  const job = await page.evaluate(() => window.__stress);
  const report = job.report;
  writeFileSync(REPORT_PATH, JSON.stringify({ at: new Date().toISOString(), mode: EXTERNAL_URL ? 'real' : 'synthetic', url: baseUrl, chrome: CHROME_EXE || 'playwright-bundled', ...(report || {}), driverError: job.error || null }, null, 2));
  writeFileSync(CONSOLE_PATH, consoleLines.join('\n'));

  if (job.status === 'error' || report?.fatal) {
    console.error('PROBE THREW:', job.error || report.fatal);
    process.exitCode = 2;
  } else {
    const checks = report?.checks || [];
    const failed = checks.filter((c) => !c.ok);
    for (const c of checks) console.log(`${c.ok ? 'PASS' : 'FAIL'}  ${c.name}${c.ok ? '' : ' :: ' + JSON.stringify(c.extra)}`);
    console.log(`\nSTRESS RESULT: ${checks.length - failed.length}/${checks.length} checks passed`);
    console.log('metrics:', JSON.stringify(report.metrics, null, 1));
    const engineWarnings = (report.warnings || []).filter((w) => !/limiter is unavailable|AudioWorklet/i.test(w));
    console.log(`engine warnings: ${engineWarnings.length}; engine errors: ${(report.errors || []).length}`);
    for (const w of engineWarnings.slice(0, 10)) console.log('  warn:', w.slice(0, 240));
    for (const e of (report.errors || []).slice(0, 10)) console.log('  error:', e.slice(0, 240));
    const pageErrors = consoleLines.filter((l) => l.startsWith('[pageerror]') || /\[error\]/.test(l) && !/404|covers/.test(l));
    console.log(`browser console lines: ${consoleLines.length}; relevant page errors: ${pageErrors.length} (full log: ${CONSOLE_PATH})`);
    for (const l of pageErrors.slice(0, 10)) console.log('  page:', l.slice(0, 300));
    if (failed.length) process.exitCode = 1;
  }
} catch (err) {
  console.error('stress-probe setup/driver failed:', err);
  writeFileSync(CONSOLE_PATH, consoleLines.join('\n'));
  process.exitCode = 2;
} finally {
  try { await browser?.close(); } catch { /* already gone */ }
  try { await new Promise((resolve) => { if (server) server.close(() => resolve()); else resolve(); }); } catch { /* nothing */ }
}
