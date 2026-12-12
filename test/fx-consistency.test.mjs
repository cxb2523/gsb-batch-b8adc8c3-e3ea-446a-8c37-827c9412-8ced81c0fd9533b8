// Preview/export consistency for the effect rack: bypass transparency, automation vs.
// manual parameter priority, mid-timeline start vs. full render, segmented long renders,
// and stability under repeated graph rebuilds. These are the properties that make "what
// you hear is what you export" hold; every check renders through the same shared graph
// the browser and the server both use.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { OfflineAudioContext, AudioWorkletNode } from 'node-web-audio-api';
import { buildProjectGraph, loadWorklets, setWorkletNode, structureKey, EFFECTS, effectDefaults } from '../public/js/engine/graph.js';
import { renderSegment } from '../server/render-core.js';
import { renderMix, writeWav, prerollFor } from '../server/audio.js';

setWorkletNode(AudioWorkletNode);
// file: URL — node-web-audio-api loads the worklet as an ES module (plain Windows paths fail).
const WORKLET = new URL('../public/js/engine/dsp-worklet.js', import.meta.url).href;
const SR = 48000;

// Deterministic stereo signal, a function of absolute timeline position.
const tone = (t, ch) => 0.3 * Math.sin(2 * Math.PI * 220 * t + ch) * (0.5 + 0.5 * Math.sin(2 * Math.PI * 2 * t));

function makeProject({ trackFx = [], busFx = [], masterFx = [], trackAuto, busAuto, masterAuto, dur = 4, clip = {} } = {}) {
  return {
    sampleRate: SR,
    master: { gain: 0, effects: masterFx, ...(masterAuto ? { automation: masterAuto } : {}) },
    tracks: [
      { id: 'bus1', kind: 'bus', gain: 0, pan: 0, sends: [], clips: [], effects: busFx, ...(busAuto ? { automation: busAuto } : {}) },
      {
        id: 'trk1', gain: 0, pan: 0, sends: [{ id: 'snd1', busId: 'bus1', level: -6, pre: false }],
        clips: [{ id: 'clp1', assetId: 'ast1', start: 0, offset: 0, duration: dur, gain: 0, fadeIn: 0, fadeOut: 0, ...clip }],
        effects: trackFx, ...(trackAuto ? { automation: trackAuto } : {}),
      },
    ],
  };
}

function toneBuffer(ctx, seconds) {
  const b = ctx.createBuffer(2, Math.round(seconds * SR), SR);
  for (let c = 0; c < 2; c++) { const d = b.getChannelData(c); for (let i = 0; i < d.length; i++) d[i] = tone(i / SR, c); }
  return b;
}

// Render [from, to) of the project through the shared graph (what the browser plays).
async function renderGraph(project, { from = 0, to, mutate } = {}) {
  to = to ?? Math.max(...project.tracks.flatMap((t) => t.clips.map((c) => c.start + c.duration)));
  const ctx = new OfflineAudioContext(2, Math.round((to - from) * SR), SR);
  await loadWorklets(ctx, WORKLET);
  const g = buildProjectGraph(ctx, project, new Map([['ast1', toneBuffer(ctx, to + 1)]]), { from, to, when: 0 });
  if (mutate) mutate(g);
  const out = await ctx.startRendering();
  g.stop();
  return [out.getChannelData(0).slice(), out.getChannelData(1).slice()];
}

// Max |a - b| over both channels; aOff/bOff shift the read positions (samples).
const maxDiff = (a, b, aOff = 0, bOff = 0) => {
  let d = 0;
  const n = Math.min(a[0].length - aOff, b[0].length - bOff);
  for (let ch = 0; ch < 2; ch++) for (let i = 0; i < n; i++) d = Math.max(d, Math.abs(a[ch][i + aOff] - b[ch][i + bOff]));
  return d;
};

// ── 1. Bypass transparency ───────────────────────────────────────────────
// A bypassed effect is exactly transparent on tracks, buses and the master chain,
// for every effect type — including effects that carry automation.
{
  const ref = await renderGraph(makeProject());
  for (const type of Object.keys(EFFECTS)) {
    for (const where of ['trackFx', 'busFx', 'masterFx']) {
      const fx = { id: 'fx1', type, enabled: false, params: { ...effectDefaults(type) } };
      const auto = Object.fromEntries(Object.keys(EFFECTS[type].params).filter((k) => EFFECTS[type].params[k].type === 'number').map((k) => [`fx:fx1:${k}`, [{ time: 0, value: EFFECTS[type].params[k].minimum ?? 0 }, { time: 4, value: EFFECTS[type].params[k].maximum ?? 1 }]]));
      const proj = makeProject({ [where]: [fx], ...(where === 'trackFx' ? { trackAuto: auto } : where === 'busFx' ? { busAuto: auto } : { masterAuto: auto }) });
      const out = await renderGraph(proj);
      const d = maxDiff(out, ref);
      assert.ok(d < 1e-6, `bypassed ${type} on ${where} must be transparent (maxDiff ${d})`);
    }
  }
}

test('bypass → re-enable restores the exact processed sound (track, bus, master)', async () => {
  for (const where of ['trackFx', 'busFx', 'masterFx']) {
    const fx = { id: 'fx1', type: 'eq', enabled: true, params: { lowGain: 12, mid1Gain: -6 } };
    const auto = { trackFx: { trackAuto: { 'fx:fx1:lowGain': [{ time: 0, value: -12 }, { time: 4, value: 12 }] } }, busFx: { busAuto: { 'fx:fx1:lowGain': [{ time: 0, value: -12 }, { time: 4, value: 12 }] } }, masterFx: { masterAuto: { 'fx:fx1:lowGain': [{ time: 0, value: -12 }, { time: 4, value: 12 }] } } }[where];
    const on1 = await renderGraph(makeProject({ [where]: [fx], ...auto }));
    await renderGraph(makeProject({ [where]: [{ ...fx, enabled: false }], ...auto })); // bypassed in between
    const on2 = await renderGraph(makeProject({ [where]: [fx], ...auto }));
    assert.equal(maxDiff(on1, on2), 0, `re-enabled effect on ${where} must sound identical`);
  }
});

// ── 2. Automation wins over manual parameter changes ─────────────────────
test('manual drag (graph.update) never overrides an automated parameter', async () => {
  const cases = [
    ['gain', { gain: 0 }, { 'fx:fx1:gain': [{ time: 0, value: -40 }, { time: 4, value: -40 }] }, { gain: 24 }],
    ['eq', {}, { 'fx:fx1:lowGain': [{ time: 0, value: -24 }, { time: 4, value: -24 }] }, { lowGain: 24, mid1Gain: 12 }],
    ['saturation', {}, { 'fx:fx1:drive': [{ time: 0, value: 30 }, { time: 4, value: 30 }] }, { drive: 0, mix: 0 }],
  ];
  for (const where of ['trackFx', 'masterFx']) {
    for (const [type, params, auto, dragged] of cases) {
      const fx = { id: 'fx1', type, enabled: true, params };
      const autoKey = where === 'trackFx' ? 'trackAuto' : 'masterAuto';
      const proj = makeProject({ [where]: [fx], [autoKey]: auto });
      const undisturbed = await renderGraph(proj);
      const proj2 = JSON.parse(JSON.stringify(proj));
      const list = where === 'trackFx' ? proj2.tracks[1].effects : proj2.master.effects;
      Object.assign(list[0].params, dragged);
      const afterDrag = await renderGraph(proj, { mutate: (g) => g.update(proj2) });
      const d = maxDiff(undisturbed, afterDrag);
      assert.ok(d < 1e-6, `automated ${type} on ${where} changed by manual drag (maxDiff ${d})`);
    }
  }
});

test('manual drag on a NON-automated effect still applies live', async () => {
  const fx = { id: 'fx1', type: 'gain', enabled: true, params: { gain: 0 } };
  const proj = makeProject({ trackFx: [fx] });
  const proj2 = JSON.parse(JSON.stringify(proj));
  proj2.tracks[1].effects[0].params.gain = -40;
  const quiet = await renderGraph(proj, { mutate: (g) => g.update(proj2) });
  const loud = await renderGraph(proj);
  assert.ok(maxDiff(quiet, loud) > 0.1, 'live param update should be audible');
});

test('structureKey: automated params and enabled force a rebuild, plain params do not', () => {
  const fx = { id: 'fx1', type: 'gain', enabled: true, params: { gain: 0 } };
  const plain = makeProject({ trackFx: [fx] });
  const automated = makeProject({ trackFx: [fx], trackAuto: { 'fx:fx1:gain': [{ time: 0, value: -6 }] } });
  const tweak = (p, v) => { const q = JSON.parse(JSON.stringify(p)); q.tracks[1].effects[0].params.gain = v; return q; };
  // No automation: param edits are live-updated (same key).
  assert.equal(structureKey(tweak(plain, 12)), structureKey(plain));
  // With automation: param edits rebuild (so the scheduled curve is re-imposed).
  assert.notEqual(structureKey(tweak(automated, 12)), structureKey(automated));
  // Bypass toggles always rebuild.
  const off = JSON.parse(JSON.stringify(plain));
  off.tracks[1].effects[0].enabled = false;
  assert.notEqual(structureKey(off), structureKey(plain));
});

// ── 3. Mid-timeline start matches the full render ────────────────────────
test('mid-start matches full render: automation, envelopes, fades (stateless path)', async () => {
  const proj = makeProject({
    dur: 12,
    clip: { fadeIn: 1.5, fadeInShape: 'equalPower', fadeOut: 2, fadeOutShape: 'sCurve', envelope: [{ time: 0, value: -12 }, { time: 6, value: 3 }, { time: 12, value: 0 }] },
    trackFx: [{ id: 'fx1', type: 'eq', enabled: true, params: {} }, { id: 'fx2', type: 'gain', enabled: true, params: {} }, { id: 'fx3', type: 'chorus', enabled: true, params: {} }],
    trackAuto: {
      volume: [{ time: 0, value: -30 }, { time: 8, value: 0 }, { time: 12, value: -6 }],
      pan: [{ time: 0, value: -1 }, { time: 12, value: 1 }],
      'fx:fx1:lowGain': [{ time: 0, value: -24 }, { time: 12, value: 24 }],
      'fx:fx1:lpFreq': [{ time: 0, value: 20000 }, { time: 12, value: 1000 }],
      'fx:fx2:gain': [{ time: 0, value: 12 }, { time: 12, value: -12 }],
    },
    masterFx: [{ id: 'fxm', type: 'saturation', enabled: true, params: {} }],
    masterAuto: { 'fx:fxm:drive': [{ time: 0, value: 0 }, { time: 12, value: 24 }] },
  });
  const full = await renderGraph(proj, { from: 0, to: 12 });
  for (const from of [2.7, 5.3, 9.1]) {
    // k-rate (worklet) params are evaluated per 128-frame quantum, so starts are aligned
    // to the render quantum — exactly what renderSegment does for export segments.
    const fromQ = Math.round((from * SR) / 128) * 128 / SR;
    const mid = await renderGraph(proj, { from: fromQ, to: 12 });
    // Modulated delay lines (chorus) need ~25 ms to refill with timeline-locked content.
    const skip = Math.round(0.05 * SR);
    const d = maxDiff(full, mid, Math.round(fromQ * SR) + skip, skip);
    assert.ok(d < 1e-5, `mid-start at ${from}s diverges from full render (maxDiff ${d})`);
  }
});

test('mid-start with stateful effects converges within the pre-roll window', async () => {
  const proj = makeProject({
    dur: 12,
    trackFx: [
      { id: 'fx1', type: 'delay', enabled: true, params: { time: 250, feedback: 0.5, mix: 0.3 } },
      { id: 'fx2', type: 'reverb', enabled: true, params: { decay: 1.2, mix: 0.3 } },
      { id: 'fx3', type: 'compressor', enabled: true, params: {} },
    ],
    trackAuto: { 'fx:fx3:threshold': [{ time: 0, value: -50 }, { time: 12, value: -5 }] },
  });
  const full = await renderGraph(proj, { from: 0, to: 12 });
  const mid = await renderGraph(proj, { from: 6, to: 12 });
  // Effect state (echoes, reverb tail, compressor envelope) needs the same settling time
  // the export gives its segments; after that the renders must agree.
  const settle = Math.round(prerollFor(proj) * SR);
  const d = maxDiff(full, mid, Math.round(6 * SR) + settle, settle);
  assert.ok(d < 1e-3, `mid-start after settle diverges (maxDiff ${d})`);
});

test('export (renderSegment) is a null test against the preview graph', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fx-cons-'));
  try {
    const wav = path.join(dir, 'ast1.wav');
    const n = 6 * SR;
    await writeWav(wav, [0, 1].map((c) => { const d = new Float32Array(n); for (let i = 0; i < n; i++) d[i] = tone(i / SR, c); return d; }), SR);
    const proj = makeProject({
      dur: 6,
      trackFx: [{ id: 'fx1', type: 'eq', enabled: true, params: {} }, { id: 'fx2', type: 'compressor', enabled: true, params: {} }, { id: 'fx3', type: 'limiter', enabled: true, params: {} }],
      trackAuto: { 'fx:fx1:lowGain': [{ time: 0, value: -20 }, { time: 6, value: 20 }], 'fx:fx2:threshold': [{ time: 0, value: -40 }, { time: 6, value: -10 }] },
      busFx: [{ id: 'fx4', type: 'reverb', enabled: true, params: { decay: 1, mix: 0.2 } }],
      masterFx: [{ id: 'fx5', type: 'gain', enabled: true, params: { gain: -3 } }, { id: 'fx6', type: 'delay', enabled: false, params: {} }],
    });
    const preview = await renderGraph(proj, { from: 0, to: 6 });
    const exported = await renderSegment(proj, { ast1: wav }, { from: 0, to: 6, contentEnd: 6 });
    const d = maxDiff(preview, exported);
    assert.ok(d < 1e-6, `preview vs export diverges (maxDiff ${d})`);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('long render: parallel segments match a single-pass render', { timeout: 120_000 }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fx-cons-'));
  try {
    const DUR = 50; // > 40 s forces the segmented path with threads > 1
    const wav = path.join(dir, 'ast1.wav');
    const n = DUR * SR;
    await writeWav(wav, [0, 1].map((c) => { const d = new Float32Array(n); for (let i = 0; i < n; i++) d[i] = tone(i / SR, c); return d; }), SR);
    const proj = makeProject({
      dur: DUR,
      trackFx: [{ id: 'fx1', type: 'eq', enabled: true, params: {} }, { id: 'fx2', type: 'compressor', enabled: true, params: {} }],
      trackAuto: { volume: [{ time: 0, value: -24 }, { time: 50, value: 0 }], 'fx:fx1:lowGain': [{ time: 0, value: -18 }, { time: 40, value: 18 }, { time: 50, value: 0 }] },
      busFx: [{ id: 'fx3', type: 'reverb', enabled: true, params: { decay: 1.2, mix: 0.25 } }],
      masterFx: [{ id: 'fx4', type: 'limiter', enabled: true, params: {} }],
    });
    const assetPath = () => wav;
    const single = await renderMix(proj, assetPath, { threads: 1 });
    const segmented = await renderMix(proj, assetPath, { threads: 4 });
    const d = maxDiff(single.channels, segmented.channels);
    assert.ok(d < 5e-4, `segmented render diverges from single-pass (maxDiff ${d})`);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

// ── 4. Stability under repeated rebuilds ─────────────────────────────────
test('repeated build/render/stop cycles stay correct and do not grow memory', { timeout: 120_000 }, async () => {
  const cycles = 300;
  const projOn = makeProject({
    trackFx: [{ id: 'fx1', type: 'eq', enabled: true, params: { lowGain: 9 } }, { id: 'fx2', type: 'limiter', enabled: true, params: {} }, { id: 'fx3', type: 'chorus', enabled: true, params: {} }],
    trackAuto: { 'fx:fx1:lowGain': [{ time: 0, value: -9 }, { time: 1, value: 9 }] },
  });
  const projOff = JSON.parse(JSON.stringify(projOn));
  projOff.tracks[1].effects[0].enabled = false;
  projOff.tracks[1].effects[1].enabled = false;
  projOff.tracks[1].effects[2].enabled = false;
  const refOn = await renderGraph(projOn, { to: 1 });
  const refOff = await renderGraph(projOff, { to: 1 });
  assert.ok(maxDiff(refOn, refOff) > 0.01, 'test premise: the effect chain must be audible');
  // RSS (not heapUsed): the native audio buffers live outside the V8 heap. If graphs or
  // their buffers were retained across stop(), RSS would grow roughly linearly in cycles.
  const rss = [];
  for (let i = 0; i < cycles; i++) {
    // Alternate enabled/bypassed like a user toggling switches; every render must match
    // the reference exactly — no residue from earlier graphs.
    const out = await renderGraph(i % 2 ? projOff : projOn, { to: 1 });
    const d = maxDiff(out, i % 2 ? refOff : refOn);
    assert.ok(d < 1e-6, `cycle ${i}: render diverges (maxDiff ${d})`);
    if (i === 49 || i === cycles - 1) rss.push(process.memoryUsage().rss);
  }
  assert.ok(rss[1] - rss[0] < 96 * 1024 * 1024, `RSS grew by ${Math.round((rss[1] - rss[0]) / 1048576)} MB over ${cycles} cycles`);
});
