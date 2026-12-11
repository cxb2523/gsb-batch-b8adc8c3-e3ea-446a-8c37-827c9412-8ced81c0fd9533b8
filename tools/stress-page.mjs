// Runs INSIDE the probe page against the REAL engine module (same instance as main.js).
// Self-contained: Playwright serializes this function via toString.
export async function pageProbe() {
  const E = await import('/js/engine.js');
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const report = { checks: [], warnings: [], errors: [], metrics: {}, phases: {} };
  const safeExtra = (x) => { try { return x === undefined ? null : JSON.parse(JSON.stringify(x)); } catch { return String(x); } };
  const check = (cond, name, extra) => {
    report.checks.push({ ok: !!cond, name, extra: safeExtra(extra) });
  };
  const fmtArg = (x) => { try { return typeof x === 'string' ? x : (x && (x.stack || x.message)) ? String(x.message || x.stack).split('\n')[0] : String(x); } catch { return '?'; } };
  const cw = console.warn.bind(console), ce = console.error.bind(console);
  console.warn = (...a) => { try { report.warnings.push(a.map(fmtArg).join(' ').slice(0, 400)); } catch {} cw(...a); };
  console.error = (...a) => { try { report.errors.push(a.map(fmtArg).join(' ').slice(0, 500)); } catch {} ce(...a); };

  // Archive every source record the engine creates (polled), for overlap/timing audits.
  const archive = new Set();
  const liveSamples = [];
  const archiver = setInterval(() => {
    for (const l of E.LAYERS) {
      const s = E.state.layers[l.id];
      if (s.cur) archive.add(s.cur);
      for (const x of s.tails) archive.add(x);
    }
    try { liveSamples.push(E.sourceHealth().live); } catch {}
  }, 8);

  const health = () => E.sourceHealth();
  const snap = () => {
    const layers = {};
    for (const l of E.LAYERS) {
      const s = E.state.layers[l.id];
      layers[l.id] = { song: s.song, loading: s.loading, syncing: s.syncing, bufferBpm: s.bufferBpm,
        cur: s.cur ? { song: s.cur.song, when: s.cur.when, startAt: s.cur.startAt, stopAt: s.cur.stopAt, bpm: s.cur.bpm, kind: s.cur.kind } : null,
        tails: s.tails.map((x) => ({ song: x.song, when: x.when, startAt: x.startAt, stopAt: x.stopAt, bpm: x.bpm, kind: x.kind })) };
    }
    return { health: health(), cache: E.cacheBytes(), layers, heard: E.tempoStatus().heard, bpm: E.state.bpm, transportStart: E.state.transportStart, now: E.clockNow() };
  };
  const waitFor = async (fn, timeout = 20000, label = '') => {
    const t0 = performance.now();
    let last = null;
    while (performance.now() - t0 < timeout) { try { last = fn(); if (last) return last; } catch (e) { last = String(e); } await sleep(25); }
    report.checks.push({ ok: false, name: `waitFor timed out: ${label}`, extra: String(last).slice(0, 300) });
    return null;
  };
  const settle = async (ms) => { await sleep(ms); };
  // Wait until every layer's replacement has landed and its outgoing tails have ended: the
  // contract is bar-quantized, so a fixed short sleep can catch a legitimate pending bar line.
  const waitQuiet = async (timeout = 15000) => {
    const ok = await waitFor(() => {
      const h = health();
      const tailsClear = E.LAYERS.every((l) => E.state.layers[l.id].tails.length === 0);
      const loadsClear = E.LAYERS.every((l) => !E.state.layers[l.id].loading && !E.state.layers[l.id].syncing);
      return h.live === E.LAYERS.length && tailsClear && loadsClear;
    }, timeout, 'transport quiescence');
    if (ok) await sleep(250); // let the final ended/gone tasks settle
    return ok;
  };
  const auditOverlaps = (limit = 0.06) => {
    const byLayer = {};
    for (const x of archive) {
      if (!x || x.kind !== 'layer') continue;
      (byLayer[x.layerId] ||= []).push(x);
    }
    const problems = [];
    for (const [lid, xs] of Object.entries(byLayer)) {
      const iv = xs.map((x) => ({ song: x.song, lo: x.startAt, hi: x.stopAt === Infinity ? Infinity : x.stopAt }))
        .filter((v) => !(Number.isFinite(v.hi) && v.hi <= v.lo + 1e-9));
      iv.sort((a, b) => a.lo - b.lo);
      for (let i = 0; i < iv.length; i++) for (let j = i + 1; j < iv.length; j++) {
        const ov = Math.min(iv[i].hi, iv[j].hi) - Math.max(iv[i].lo, iv[j].lo);
        if (ov > limit && iv[i].song !== iv[j].song) problems.push({ lid, a: iv[i], b: iv[j], overlap: +ov.toFixed(4) });
      }
    }
    return problems;
  };
  const gridCheck = (tag, bpm) => {
    const sr = E.ctx.sampleRate, bar = Math.round((4 * 60 / bpm) * sr) / sr, ts = E.state.transportStart;
    for (const l of E.LAYERS) {
      const x = E.state.layers[l.id].cur;
      check(!!x, `${tag}: ${l.id} has a current source`);
      if (!x) continue;
      const k = (x.when - ts) / bar;
      check(Math.abs(k - Math.round(k)) < 1e-6, `${tag}: ${l.id} on bar grid @${bpm} (k=${k.toFixed(3)}, when=${x.when.toFixed(4)})`);
      check(Math.abs(Math.round(x.when * sr) - x.when * sr) < 1, `${tag}: ${l.id} sample-aligned`);
      check(x.bpm === bpm, `${tag}: ${l.id} source bpm ${x.bpm} === clock ${bpm}`);
    }
  };
  const dh = (h0) => { const h = health(); return { cut: h.cut - h0.cut, orphaned: h.orphaned - h0.orphaned, stray: h.stray - h0.stray, offTempo: h.offTempo - h0.offTempo, live: h.live }; };

  try {
    // ---- ensure the shared engine is live and the compact manifest is in ----
    await E.loadManifest('stems.json');
    E.ensureCtx();
    if (E.ctx.state !== 'running') { try { await E.ctx.resume(); } catch {} }
    await waitFor(() => E.ctx.state === 'running', 5000, 'ctx running');
    report.metrics.ctxState = E.ctx.state;
    report.metrics.sampleRate = E.ctx.sampleRate;
    report.metrics.baseLatency = E.ctx.baseLatency;

    // ---- P0 initial mix + play ----
    {
      const h0 = health(), w0 = report.warnings.length;
      await E.selectStem('groove', 'Song 01', { noAutoplay: true });
      await E.selectStem('lead', 'Song 02', { noAutoplay: true });
      await E.selectStem('texture', 'Song 03', { noAutoplay: true });
      await sleep(300);
      await E.play();
      await waitFor(() => health().live >= 3 && E.state.playing, 15000, 'play live=3');
      await settle(2600); // cross at least one bar at 120
      const st = snap();
      report.phases.P0 = { st: { health: st.health, heard: st.heard, bpm: st.bpm, songs: Object.fromEntries(E.LAYERS.map((l) => [l.id, E.state.layers[l.id].song])) } };
      check(E.state.playing, 'P0 playing');
      check(st.health.live === 3, `P0 live===3 (got ${st.health.live})`, st.health);
      check(dh(h0).cut + dh(h0).orphaned + dh(h0).stray + dh(h0).offTempo === 0, 'P0 no backstop increments', dh(h0));
      gridCheck('P0', 120);
      check(report.warnings.slice(w0).filter((w) => !/limiter is unavailable|AudioWorklet/i.test(w)).length === 0, 'P0 no engine warnings', report.warnings.slice(w0, w0 + 4));
    }

    // ---- P1/A1: 30 rapid groove switches at ~20 ms spacing, tempo locked ----
    {
      E.state.autoTempo = false; E.state.tempoTouched = true;
      const h0 = health(), w0 = report.warnings.length;
      const songs = Array.from({ length: 30 }, (_, i) => `Song ${String((i % 12) + 1).padStart(2, '0')}`);
      const t0 = performance.now();
      const pending = [];
      for (const song of songs) { pending.push(E.selectStem('groove', song)); await sleep(20); }
      await Promise.allSettled(pending);
      report.metrics.p1BurstMs = +(performance.now() - t0).toFixed(0);
      const last = songs[29];
      await waitFor(() => E.state.layers.groove.song === last && E.state.layers.groove.cur && E.state.layers.groove.cur.song === last
        && E.state.layers.groove.tails.length === 0 && health().live === 3, 20000, 'P1 settle');
      await settle(2500);
      const st = snap();
      check(st.layers.groove.song === last, `A1 groove ends on ${last}`, st.layers.groove.song);
      check(st.layers.groove.cur && st.layers.groove.cur.song === last, 'A1 current source is the last pick');
      check(st.health.live === 3, `A1 live===3 (got ${st.health.live})`, st.health);
      check(st.layers.groove.tails.length === 0, 'A1 groove tails released');
      const d = dh(h0); check(d.cut + d.orphaned + d.stray + d.offTempo === 0, 'A1 health counters unchanged', d);
      const ov = auditOverlaps(); check(ov.length === 0, 'A1 no cross-song overlap >60ms', ov.slice(0, 4));
      gridCheck('A1', 120);
      check(report.warnings.slice(w0).length === 0, 'A1 no engine warnings', report.warnings.slice(w0, w0 + 5));
      report.phases.P1 = { health: st.health, overlap: ov.length };
    }

    // ---- P2/A2: 20 hold-pick-release rounds (lowpass) ----
    {
      const h0 = health(), w0 = report.warnings.length;
      const perRound = [];
      for (let i = 0; i < 20; i++) {
        const lid = E.LAYERS[i % 3].id;
        const song = `Song ${String(((i * 5) % 12) + 1).padStart(2, '0')}`;
        E.fxStart('lowpass');
        await E.selectStem(lid, song);
        await sleep(30);
        E.fxStop();
        await sleep(120);
        const cur = E.state.layers[lid].cur;
        perRound.push({ i, lid, song, ok: !!cur && cur.song === song, when: cur && cur.when });
        await sleep(220);
      }
      const bad = perRound.filter((r) => !r.ok);
      check(bad.length === 0, `A2 all 20 hold-pick-release rounds land the picked song (bad ${bad.length})`, bad.slice(0, 5));
      await waitQuiet();
      let st = snap();
      check(st.health.live === 3, `A2 live===3 after rounds (got ${st.health.live})`, st.health);
      check(E.LAYERS.every((l) => st.layers[l.id].tails.length === 0), 'A2 tails all released');
      const d = dh(h0); check(d.cut + d.orphaned + d.stray + d.offTempo === 0, 'A2 health counters unchanged', d);
      check(auditOverlaps().length === 0, 'A2 no cross-song overlap');
      check(report.warnings.slice(w0).length === 0, 'A2 no engine warnings', report.warnings.slice(w0, w0 + 5));
      report.phases.P2 = { perRoundOk: perRound.filter((r) => r.ok).length };

      // ---- P2b: all three picked in one hold, one simultaneous release ----
      const w1 = report.warnings.length;
      E.fxStart('phaser');
      await sleep(20);
      const picks = [['groove', 'Song 04'], ['lead', 'Song 05'], ['texture', 'Song 06']];
      for (const [lid, song] of picks) await E.selectStem(lid, song);
      E.fxStop();
      await sleep(150);
      const whens = E.LAYERS.map((l) => E.state.layers[l.id].cur && E.state.layers[l.id].cur.when);
      check(whens.every((w) => typeof w === 'number'), 'A2b all layers scheduled');
      check(Math.max(...whens) - Math.min(...whens) <= 1 / E.ctx.sampleRate + 1e-9, `A2b simultaneous drop within 1 sample (spread ${(Math.max(...whens) - Math.min(...whens)).toFixed(7)}s)`, whens);
      await waitQuiet();
      st = snap();
      check(st.health.live === 3, 'A2b live===3', st.health);
      check(E.LAYERS.every((l, i) => st.layers[l.id].cur && st.layers[l.id].cur.song === picks[i][1]), 'A2b all picked songs current');
      check(report.warnings.slice(w1).length === 0, 'A2b no warnings', report.warnings.slice(w1, w1 + 5));

      // ---- P2c: 20 rapid Stutter cycles, some taps shorter than the grid lead ----
      const h2 = health(), w2 = report.warnings.length;
      for (let i = 0; i < 20; i++) {
        E.fxStart('stutter');
        await sleep(i % 3 === 0 ? 8 : 55);
        if (i % 4 === 0) E.setFxParam('stutter', 'len', [4, 8, 16, 32][i % 4]);
        E.fxStop();
        await sleep(15);
      }
      await settle(2500);
      st = snap();
      check(st.health.live === 3, `A2c Stutter cycles leave 3 live sources (got ${st.health.live})`, st.health);
      check(E.LAYERS.every((l) => st.layers[l.id].tails.length === 0), 'A2c no tails');
      const d2 = dh(h2); check(d2.cut + d2.orphaned + d2.stray + d2.offTempo === 0, 'A2c health unchanged', d2);
      check(report.warnings.slice(w2).length === 0, 'A2c no warnings', report.warnings.slice(w2, w2 + 6));

      // ---- P2d: Tape stop with an in-hold swap ----
      const w3 = report.warnings.length;
      E.fxStart('tapestop');
      await sleep(120);
      await E.selectStem('lead', 'Song 07');
      await sleep(250);
      E.fxStop();
      await settle(4000);
      st = snap();
      check(st.health.live === 3, 'A2d tape stop leaves 3 live', st.health);
      check(st.layers.lead.cur && st.layers.lead.cur.song === 'Song 07', 'A2d tape-stop swap current');
      check(report.warnings.slice(w3).length === 0, 'A2d no warnings', report.warnings.slice(w3, w3 + 6));
    }

    // ---- P3/A3: 20 rounds of rapid tempo nudges + a switch ----
    {
      E.state.autoTempo = false;
      const h0 = health(), w0 = report.warnings.length;
      const tempos = [104, 112, 120, 128, 136];
      let convergeFails = 0; const detail = [];
      for (let i = 0; i < 20; i++) {
        const target = tempos[i % tempos.length];
        E.setBpm(Math.max(80, target - 6));
        E.setBpm(Math.min(140, target + 4));
        E.setBpm(target);
        const lid = E.LAYERS[i % 3].id;
        const song = `Song ${String(((i * 3 + 2) % 12) + 1).padStart(2, '0')}`;
        const pick = E.selectStem(lid, song);
        const ok = await waitFor(() => {
          const all = E.LAYERS.every((l) => { const s = E.state.layers[l.id]; return s.song && !s.loading && !s.syncing && s.bufferBpm === target && s.cur && s.cur.bpm === target; });
          return E.state.bpm === target && all;
        }, 25000, `tempo converge ${target}#${i}`);
        await pick;
        if (!ok) { convergeFails++; detail.push({ i, target, snap: snap() }); }
        await sleep(400);
      }
      await waitQuiet();
      const st = snap();
      check(convergeFails === 0, `A3 all 20 tempo rounds converged (fails ${convergeFails})`, detail.slice(0, 2));
      check(st.bpm === tempos[19 % tempos.length], `A3 final bpm ${tempos[19 % tempos.length]} (got ${st.bpm})`);
      check(st.heard === st.bpm, `A3 heard tempo ${st.heard} === asked ${st.bpm}`);
      check(E.LAYERS.every((l) => st.layers[l.id].cur && st.layers[l.id].cur.bpm === st.bpm && st.layers[l.id].bufferBpm === st.bpm), 'A3 every layer at current tempo');
      check(st.health.live === 3, `A3 live===3 (got ${st.health.live})`, st.health);
      check(E.LAYERS.every((l) => st.layers[l.id].tails.length === 0), 'A3 no tails');
      const d = dh(h0); check(d.cut + d.orphaned + d.stray + d.offTempo === 0, 'A3 health unchanged', d);
      gridCheck('A3', st.bpm);
      check(auditOverlaps().length === 0, 'A3 no overlap across tempo rounds');
      check(report.warnings.slice(w0).length === 0, 'A3 no warnings', report.warnings.slice(w0, w0 + 8));
    }

    // ---- P4/A4: 30 replaces while renders are in flight (driver throttles CPU) ----
    {
      const h0 = health(), w0 = report.warnings.length;
      const songs = Array.from({ length: 30 }, (_, i) => `Song ${String((i % 12) + 1).padStart(2, '0')}`);
      const pending = [];
      for (const song of songs) { pending.push(E.selectStem('groove', song)); await sleep(12); }
      const results = await Promise.allSettled(pending);
      const unexpected = results.filter((r) => r.status === 'rejected').length;
      const last = songs[29];
      await waitFor(() => E.state.layers.groove.song === last && E.state.layers.groove.cur && E.state.layers.groove.cur.song === last && health().live === 3, 25000, 'A4 settle');
      await settle(3000);
      const st = snap();
      check(unexpected === 0, `A4 no unexpected rejections (${unexpected})`);
      check(st.layers.groove.song === last, `A4 only last pick owns layer (${last})`, st.layers.groove.song);
      check(st.layers.groove.cur && st.layers.groove.cur.song === last, 'A4 only last pick reaches a source');
      check(st.health.live === 3, `A4 live===3 (got ${st.health.live})`, st.health);
      check(st.layers.groove.tails.length === 0, 'A4 tails released');
      const d = dh(h0); check(d.cut + d.orphaned + d.stray + d.offTempo === 0, 'A4 health unchanged', d);
      check(auditOverlaps().length === 0, 'A4 no late/overlap insertion');
      check(report.warnings.slice(w0).filter((w) => !/stretch worker failed/i.test(w)).length === 0, 'A4 no warnings', report.warnings.slice(w0, w0 + 6));
      report.phases.P4 = { cache: st.cache };
    }

    // ---- P5/A5: 50 mixed cycles, latency + memory stability ----
    {
      if (globalThis.gc) { try { globalThis.gc(); } catch {} }
      const mem0 = performance.memory ? performance.memory.usedJSHeapSize : 0;
      const h0 = health(), w0 = report.warnings.length;
      const pool = ['Song 01', 'Song 03', 'Song 05', 'Song 07', 'Song 09', 'Song 11'];
      const lat = []; const samples = [];
      for (let i = 0; i < 50; i++) {
        const lid = E.LAYERS[i % 3].id;
        const song = pool[i % pool.length];
        const t0 = performance.now();
        await E.selectStem(lid, song);
        lat.push(performance.now() - t0);
        if (i % 2 === 0) E.setBpm(i % 4 === 0 ? 112 : 128, { immediate: true });
        if (i % 3 === 0) { E.fxStart(i % 6 === 0 ? 'stutter' : 'lowpass'); await sleep(25); E.fxStop(); }
        await sleep(120);
        if (i % 10 === 9) {
          await sleep(120);
          samples.push({ i, heapMB: performance.memory ? +(performance.memory.usedJSHeapSize / 1048576).toFixed(1) : 0, live: health().live, entries: E.cacheBytes().entries, rendersMB: +(E.cacheBytes().renders / 1048576).toFixed(1) });
        }
      }
      await settle(4000);
      const st = snap();
      const first = lat.slice(0, 10).reduce((a, b) => a + b, 0) / 10;
      const last = lat.slice(-10).reduce((a, b) => a + b, 0) / 10;
      const mem1 = performance.memory ? performance.memory.usedJSHeapSize : 0;
      report.metrics.a5 = { firstAvgMs: +first.toFixed(2), lastAvgMs: +last.toFixed(2), maxMs: +Math.max(...lat).toFixed(2), mem0MB: +(mem0 / 1048576).toFixed(1), mem1MB: +(mem1 / 1048576).toFixed(1), samples, cache: st.cache };
      check(last <= first * 1.2 + 5, `A5 switch response stable (first ${first.toFixed(1)}ms last ${last.toFixed(1)}ms, +20% budget)`);
      check(st.health.live === 3, `A5 final live===3 (got ${st.health.live})`, st.health);
      check(E.LAYERS.every((l) => st.layers[l.id].tails.length === 0), 'A5 no tails');
      const d = dh(h0); check(d.cut + d.orphaned + d.stray + d.offTempo === 0, 'A5 health unchanged', d);
      const liveMax = Math.max(...samples.map((s) => s.live));
      check(liveMax <= 6, `A5 transient live count bounded (max ${liveMax})`, samples);
      const heaps = samples.map((s) => s.heapMB);
      const growth = heaps.length > 1 ? heaps[heaps.length - 1] - heaps[0] : 0;
      check(growth < 150, `A5 JS heap growth bounded (${growth} MB across run)`, samples);
      check(report.warnings.slice(w0).length === 0, 'A5 no warnings', report.warnings.slice(w0, w0 + 8));
    }
  } catch (e) {
    report.fatal = String(e && e.stack || e);
  } finally {
    clearInterval(archiver);
    report.archiveRecords = archive.size;
    report.metrics.liveMax = liveSamples.length ? Math.max(...liveSamples) : 0;
    report.metrics.liveOver3Samples = liveSamples.filter((n) => n > E.LAYERS.length).length;
    report.metrics.liveSamples = liveSamples.length;
  }
  report.done = true;
  return report;
}
