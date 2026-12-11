// Lifecycle tests for web/src/gpu.js with a mock WebGPU device and a synthetic shared-memory frame.
//
//   node --test tests/gpu_lifecycle.test.mjs
//   node --test tests/                 (also runs tests/ini.test.mjs)
//
// These mirror the task's acceptance checks: settings/resize switches take effect on the next frame with no reads of old-size
// intermediates (A1/A2), twenty switch rounds leave a stable resource count and bounded per-frame work (A3/A4), stop/dispose
// releases the previous game's resources and invalidates pending depth readbacks while a fresh Renderer works (A5), and the mirror,
// environment and fold writes are encoded before the picture reads them (A6).
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  makeMockDevice, installGpuGlobals, installNavigator, MemEnv, writeFrame, makeCanvas, makeRenderer, standardDraws, flush,
  assertEncoderUsesLiveResources, RT_MIRROR,
} from './gpu-mock.mjs';

test('A1: a settings switch applies the new picture/mirror/reflection sizes on the first frame and never binds the old set', async () => {
  const device = makeMockDevice();
  const env = new MemEnv();
  const canvas = makeCanvas(device);
  const r = await makeRenderer(env, device, canvas);

  r.draw(writeFrame(env, { scale: 2, reflections: 0, narrow: 1, draws: standardDraws }));
  await flush();
  assert.equal(env.depthSeq(), 1, 'the first frame delivers its depth readback');
  assert.equal(r.res.pic.w, 1024);
  assert.equal(r.res.pic.h, 896);
  assert.equal(r.res.rvm.w, 512);
  assert.equal(r.res.rvm.h, 128);
  assert.equal(r.res.envSize, 64);
  assert.equal(r.res.env[0].w, 64);
  const oldRes = r.res;

  // scale 4 + High reflections + a 16:9-ish narrow factor, as consecutive quality/window changes would produce
  r.draw(writeFrame(env, { scale: 4, reflections: 2, narrow: 0.75, draws: standardDraws }));
  await flush();
  assert.equal(r.res.pic.w, 2730, 'the new picture width is live');
  assert.equal(r.res.pic.h, 1792, 'the new picture height is live');
  assert.equal(r.res.rvm.w, 1024, 'the new mirror width is live');
  assert.equal(r.res.rvm.h, 256, 'the new mirror height is live');
  assert.equal(r.res.envSize, 128, 'High reflection resolution is live');
  assert.equal(r.res.env[0].w, 128);
  assert.equal(env.depthSeq(), 2, 'the switched frame still delivers its depth readback');

  // the old set was released immediately (timely release, A3)
  for (const t of [oldRes.pic, oldRes.rvm, ...oldRes.env]) {
    assert.ok(t.color.destroyed && t.depth.destroyed, 'old target color+depth destroyed');
  }
  for (const t of [oldRes.prev, oldRes.scene, oldRes.sphere, oldRes.spherePrev]) assert.ok(t.destroyed, 'old intermediate destroyed');

  // the latest encoder renders into and binds exactly the current set
  const enc = device.queue.submits.at(-1)[0];
  const mirrorPass = enc.passes.find(p => p.desc.colorAttachments[0].view === r.res.rvm.colorView);
  assert.ok(mirrorPass, 'the latest frame renders the mirror into the current rvm texture');
  const rvmBind = enc.passes.flatMap(p => p.binds).find(b => b.g === r.res.rvm.group);
  assert.ok(rvmBind, 'the latest picture binds the current rvm group');
  assert.equal(rvmBind.g.entries[0].resource, r.res.rvm.colorView, 'the rvm group points at the current mirror view');
  assertEncoderUsesLiveResources(assert, enc);
  assert.equal(r.lifecycleStats().rebuilds, 1);
  await r.dispose();
});

test('A2: repeated canvas size changes with switches settle on the last settings and keep the canvas backing store consistent', async () => {
  const device = makeMockDevice();
  const env = new MemEnv();
  const canvas = makeCanvas(device, 800, 600);
  const r = await makeRenderer(env, device, canvas);

  const sequence = [
    { cw: 1280, ch: 800, scale: 2, reflections: 0, narrow: 1 },
    { cw: 1920, ch: 1080, scale: 3, reflections: 1, narrow: 0.75 },
    { cw: 640, ch: 480, scale: 1, reflections: 0, narrow: 1 },
    { cw: 2560, ch: 1440, scale: 4, reflections: 2, narrow: 0.75 },   // last setting wins
  ];
  for (const s of sequence) {
    canvas.clientWidth = s.cw; canvas.clientHeight = s.ch;
    r.draw(writeFrame(env, { scale: s.scale, reflections: s.reflections, narrow: s.narrow, draws: standardDraws }));
  }
  await flush();
  const last = sequence.at(-1);
  assert.equal(canvas.width, last.cw, 'the canvas backing store follows the last client size * dpr');
  assert.equal(r.res.pic.h, 448 * last.scale);
  assert.equal(r.res.envSize, last.reflections === 2 ? 128 : 64);
  const enc = device.queue.submits.at(-1)[0];
  // the blit pass draws into the canvas texture sized for the last window
  const blitPass = enc.passes.find(p => p.kind.startsWith('rt:') && p.desc.colorAttachments[0].view?.texture === canvas.getContext('webgpu')._tex);
  assert.ok(blitPass, 'the final frame blits to the final canvas texture');
  assertEncoderUsesLiveResources(assert, enc);
  await r.dispose();
});

test('A3/A4: twenty switch rounds return resource counts to the initial level and do not grow frame work', async () => {
  const device = makeMockDevice();
  const env = new MemEnv();
  const canvas = makeCanvas(device);
  const r = await makeRenderer(env, device, canvas);
  const settings = [
    { scale: 2, reflections: 0, narrow: 1 },
    { scale: 3, reflections: 2, narrow: 1 },
  ];
  const timings = [];
  const passCounts = [];
  for (let round = 0; round < 20; round++) {
    for (const s of [settings[round % 2], settings[(round + 1) % 2]]) {
      for (let k = 0; k < 2; k++) {
        const fp = writeFrame(env, { ...s, draws: standardDraws });
        const t0 = performance.now();
        r.draw(fp);
        timings.push(performance.now() - t0);
        passCounts.push(r.npass);
      }
      await flush(4);
    }
  }
  await flush();

  assert.equal(r.textures.size, 1, 'the decoded game-texture map does not grow with switches');
  assert.equal(r.pipelines.size, 60, 'the pipeline cache stays at the warmed key set');
  assert.equal(r.stat.rebuilds, 20, 'exactly the twenty A/B switches were counted');
  // one current picture set (20 textures) + white + palette + the one game texture + the canvas swapchain texture = 24
  assert.equal(device.live.texture, 24, `live textures after rounds: ${device.live.texture} (created ${device.total.texture}, destroyed ${device.totalDestroyed.texture})`);
  assert.equal(device.live.buffer, 12, `live buffers after rounds: ${device.live.buffer}`);
  assert.equal(device.totalDestroyed.texture, 20 * 20, 'every replaced picture set released all 20 textures');

  // per-frame work count is shape-driven, not switch-count-driven: the last frames match the first frames at the same shape
  assert.ok(Math.max(...passCounts) <= 40, `pass count bounded (max ${Math.max(...passCounts)})`);
  const q = Math.floor(timings.length / 4);
  const firstMean = timings.slice(0, q).reduce((a, b) => a + b, 0) / q;
  const lastMean = timings.slice(-q).reduce((a, b) => a + b, 0) / q;
  assert.ok(lastMean <= firstMean * 4 + 2, `encode time did not accumulate: first ${firstMean.toFixed(3)}ms last ${lastMean.toFixed(3)}ms`);

  const stats = r.lifecycleStats();
  assert.equal(stats.rebuilds, 20);
  assert.equal(stats.resTextures, 20);
  await r.dispose();
  assert.equal(device.live.texture, 0, 'dispose releases the remaining persistent/canvas textures');
  assert.equal(device.live.buffer, 0, 'dispose releases all buffers');
});

test('A5: stop()/dispose() cleans the previous game and a pending depth readback cannot publish into the dead control block', async () => {
  // a finished game: stop() is exactly what page main.js calls on exit
  const deviceA = makeMockDevice();
  const envA = new MemEnv();
  const canvasA = makeCanvas(deviceA);
  const rA = await makeRenderer(envA, deviceA, canvasA);
  rA.draw(writeFrame(envA, { scale: 2, reflections: 1, draws: standardDraws }));
  await flush();
  assert.equal(envA.depthSeq(), 1);
  assert.ok(deviceA.live.texture > 0 && deviceA.live.buffer > 0);
  rA.stop();
  await rA.dispose();
  assert.equal(rA.stopped, true);
  assert.equal(deviceA.live.texture, 0, 'stop releases all renderer textures');
  assert.equal(deviceA.live.buffer, 0, 'stop releases all renderer buffers');
  rA.stop(); // idempotent

  // a depth map still pending when the game ends: its late callback must be invalidated
  const deviceB = makeMockDevice();
  const envB = new MemEnv();
  const canvasB = makeCanvas(deviceB);
  let gate;
  deviceB.mapAsync = () => new Promise(res => { gate = res; });
  const rB = await makeRenderer(envB, deviceB, canvasB);
  rB.draw(writeFrame(envB, { scale: 2, reflections: 0, draws: standardDraws }));
  assert.equal(rB.depthBusy, true);
  assert.equal(envB.depthSeq(), 0);
  rB.stop();
  const done = rB.dispose();
  await flush(2);
  assert.equal(envB.depthSeq(), 0, 'teardown invalidates the pending readback');
  gate();
  await flush(10);
  await done;
  assert.equal(envB.depthSeq(), 0, 'a late depth callback never writes the old ctl/depth sequence');
  assert.equal(deviceB.live.texture, 0);
  assert.equal(deviceB.live.buffer, 0);

  // the next game (a fresh Renderer over fresh shared blocks, as a reload/restart probe builds) is fully functional
  for (let restart = 0; restart < 3; restart++) {
    const deviceC = makeMockDevice();
    const envC = new MemEnv();
    const canvasC = makeCanvas(deviceC);
    const rC = await makeRenderer(envC, deviceC, canvasC);
    rC.draw(writeFrame(envC, { scale: 2 + (restart % 3), reflections: restart % 2, draws: standardDraws }));
    await flush();
    assert.equal(envC.depthSeq(), 1, `restart ${restart}: its own depth readback is delivered`);
    assert.equal(envC.depthHeader().n, 1);
    assert.deepEqual(envC.depthHeader().rects, [16, 16, 16, 16]);
    assert.equal(rC.rvmReady, true);
    assert.equal(rC.sphereReady, true);
    assert.equal(rC.prevReady, true);
    await rC.dispose();
    assert.equal(deviceC.live.texture, 0, `restart ${restart}: no texture accumulation`);
    assert.equal(deviceC.live.buffer, 0, `restart ${restart}: no buffer accumulation`);
  }
});

test('A6: within a frame the mirror and environment/fold writes are encoded before the picture reads them', async () => {
  const device = makeMockDevice();
  const env = new MemEnv();
  const canvas = makeCanvas(device);
  const r = await makeRenderer(env, device, canvas);
  r.draw(writeFrame(env, { scale: 2, reflections: 2, draws: standardDraws }));
  await flush();
  const enc = device.queue.submits.at(-1)[0];
  const begins = enc.events.filter(e => e.op === 'pass-begin').map(e => e.kind);
  const mirrorIdx = begins.findIndex(k => k.includes('512x128'));   // rvm at scale 2: 512 x floor(896/7)=128
  const envIdx = begins.findIndex(k => k.includes('128x128'));       // reflections=2 -> env views are 128^2
  const picIdx = begins.findIndex(k => k.startsWith('rt:1024x896'));
  assert.ok(mirrorIdx >= 0 && picIdx >= 0 && mirrorIdx < picIdx, `mirror pass before picture pass: ${begins.join(' | ')}`);
  assert.ok(envIdx >= 0 && envIdx < picIdx, `env view passes before picture pass: ${begins.join(' | ')}`);
  assert.ok(enc.events.some(e => e.op === 'copy-tex'), 'the sphere fold copies sphere -> spherePrev');
  // the frame's mirror bind group is the same object the mirror pass wrote into
  const mirrorPass = enc.passes.find(p => p.desc.colorAttachments[0].view === r.res.rvm.colorView);
  const sceneReadsMirror = enc.passes.some(p => p.binds.some(b => b.g === r.res.rvm.group));
  assert.ok(mirrorPass && sceneReadsMirror, 'the picture reads the mirror target written earlier in the same encoder');
  await r.dispose();
});

test('switching back to a previous setting reuses the exact requested sizes after a rapid burst of changes', async () => {
  const device = makeMockDevice();
  const env = new MemEnv();
  const canvas = makeCanvas(device);
  const r = await makeRenderer(env, device, canvas);
  const burst = [
    { scale: 8, reflections: 2 }, { scale: 1, reflections: 0 }, { scale: 4, reflections: 1 },
    { scale: 2, reflections: 0 }, { scale: 2, reflections: 0 },
  ];
  for (const s of burst) r.draw(writeFrame(env, { ...s, draws: standardDraws }));
  await flush();
  // last setting is scale 2 / reflections 0; the final duplicate pair shares one key, so the burst causes three real switches
  assert.equal(r.res.pic.w, 1024);
  assert.equal(r.res.pic.h, 896);
  assert.equal(r.res.envSize, 64);
  assert.equal(r.stat.rebuilds, 3, `expected three distinct setting changes, got ${r.stat.rebuilds}`);
  assert.equal(device.live.texture, 24);
  await r.dispose();
});

test('F4: the push-constant staging buffer covers the maximum nine passes a draw record can append', async () => {
  const device = makeMockDevice();
  const env = new MemEnv();
  const canvas = makeCanvas(device);
  const r = await makeRenderer(env, device, canvas);
  // a same-setting warmup latches rvmReady/sphereReady for the aggressive frame
  r.draw(writeFrame(env, { scale: 2, reflections: 0, draws: standardDraws }));
  await flush();
  // blend NB_DEST(4) + flags road(0x40)|sphere(0x100)|gloss(4), light 0, a road specular texture present and no env override:
  // each target-7 record appends the main + NB_DEST duplicate + alpha-only + 3 road + 3 sphere passes = 9
  const aggressive = [
    ...Array.from({ length: 4 }, () => ({ target: 7, blend: 4, flags: 0x144, light: 0 })),
    { target: 8, blend: 4, flags: 0x144, light: 0 },
  ];
  r.draw(writeFrame(env, { scale: 2, reflections: 0, draws: aggressive, roadSpecular: 1 }));
  assert.ok(r.npass >= 40, `expected the dense pass expansion (~44), got ${r.npass}`);
  assert.ok(r.push.byteLength >= r.npass * 128,
    `CPU staging ${r.push.byteLength} bytes cannot hold ${r.npass} passes (${r.npass * 128})`);
  assert.ok(r.buffers.push.size >= r.npass * 128, 'the GPU push buffer is sized to the exact pass count');
  await r.dispose();
});

test('F3: a queue.submit failure clears the depth readback gate so later frames still read depth', async () => {
  const device = makeMockDevice();
  const env = new MemEnv();
  const canvas = makeCanvas(device);
  const r = await makeRenderer(env, device, canvas);
  const origSubmit = device.queue.submit.bind(device.queue);
  device.queue.submit = () => { throw new Error('injected submit failure'); };
  assert.throws(() => r.draw(writeFrame(env, { scale: 2, reflections: 0, draws: standardDraws })), /injected submit failure/);
  assert.equal(r.depthBusy, false, 'the depth gate must not latch after a failed submit');

  device.queue.submit = origSubmit;
  r.draw(writeFrame(env, { scale: 2, reflections: 0, draws: standardDraws }));
  await flush();
  assert.equal(env.depthSeq(), 1, 'depth readback works again on the next healthy frame');
  assert.equal(r.depthBusy, false);
  await r.dispose();
});

test('F5: disposing a renderer before init finishes rejects init and leaves no live device resources counted', async () => {
  const device = makeMockDevice();
  const env = new MemEnv();
  const canvas = makeCanvas(device);
  installGpuGlobals();
  installNavigator(device);
  const { Renderer } = await import('../web/src/gpu.js');
  const renderer = new Renderer({ buffer: env.buf }, 0, canvas, { textContent: '' }, () => {});
  const initP = renderer.init();
  renderer.stop();                 // the game ends while init is awaiting the mocked adapter
  await assert.rejects(initP, /renderer disposed/);
  assert.equal(renderer.stopped, true);
  await renderer.dispose();       // idempotent after the aborted init
  assert.equal(device.live.texture, 0);
  assert.equal(device.live.buffer, 0);
});
