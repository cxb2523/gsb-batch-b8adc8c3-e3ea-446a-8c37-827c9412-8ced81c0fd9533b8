/* Sound for the browser build: plays what webaudio.py asks for. Short sounds are decoded into Web Audio buffers; long ones (music)
   are streamed through a few page audio elements so they do not take memory. */
(function () {
  const A = window.ttaAudio = {};
  const log = (m) => { try { if (window.tta && window.tta.plog) window.tta.plog('JS| audio ' + m); } catch (e) {} };
  let ctx = null, master = null, unlocked = false, keep = null;
  const bufs = new Map(), pend = new Map(), voices = new Map(), urls = new Map();
  // decoded sounds are kept (most recently used last) up to this many bytes; low-memory mode keeps fewer, and decodes a sound again when it is needed
  let bufBytes = 0, evicted = 0, decoded = 0;
  const CAP_NORMAL = 90 * 1024 * 1024, CAP_LOWMEM = 40 * 1024 * 1024;
  const cap = () => (window.tta && window.tta.lowmem ? CAP_LOWMEM : CAP_NORMAL);
  A.stats = () => ({ bytes: bufBytes, count: bufs.size, evicted, decoded, cap: cap(), voices: voices.size });
  const pool = [];
  function silentWav(samples) {
    const v = new DataView(new ArrayBuffer(44 + samples));
    const tag = (at, s) => { for (let i = 0; i < 4; i++) v.setUint8(at + i, s.charCodeAt(i)); };
    tag(0, 'RIFF'); v.setUint32(4, 36 + samples, true); tag(8, 'WAVE'); tag(12, 'fmt ');
    v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, 8000, true); v.setUint32(28, 8000, true);
    v.setUint16(32, 1, true); v.setUint16(34, 8, true); tag(36, 'data'); v.setUint32(40, samples, true);
    for (let i = 0; i < samples; i++) v.setUint8(44 + i, 128);
    return URL.createObjectURL(new Blob([v], { type: 'audio/wav' }));
  }
  const SILENT = silentWav(8000);

  // Audio mixing with other apps (iOS 16.4+, ignored elsewhere). "ambient" lets music from other apps keep playing under the game,
  // but the silent switch then mutes the game as well. "auto" (the default) lets the game take over the audio.
  let mixOn = false;
  A.mixOthers = (on) => { mixOn = !!on; try { if (navigator.audioSession) navigator.audioSession.type = on ? 'ambient' : 'auto'; } catch (e) { log('audioSession failed ' + e); } };
  try { if (window.localStorage.getItem('tta_mix') === '1') A.mixOthers(true); } catch (e) {}

  function context() {
    if (!ctx) {
      const C = window.AudioContext || window.webkitAudioContext;
      if (!C) return null;
      ctx = new C(); master = ctx.createGain(); master.connect(ctx.destination);
      try { ctx.addEventListener('statechange', () => { if (ctx.state !== 'running' && !document.hidden) complain('context is ' + ctx.state); else log('context ' + ctx.state); }); } catch (e) {}
    }
    return ctx;
  }
  // music elements that should be playing but are paused (an app switch paused them, or the browser refused a play()): start them again
  function resumeMusic() {
    pool.forEach((sl) => { if (sl.id && sl.el.paused && !sl.el.ended && sl.el.src && sl.el.src !== SILENT) sl.el.play().catch(() => {}); });
  }
  function wake() {
    const c = ctx; if (!c) return;
    if (c.state !== 'running') c.resume().then(() => log('context ' + c.state)).catch((e) => log('resume failed ' + e));
    if (keep && keep.paused) keep.play().catch(() => {});
    resumeMusic();
  }
  function unlock() {
    if (unlocked) { wake(); return; }
    const c = context(); if (!c) return;
    c.resume().then(() => log('context ' + c.state)).catch((e) => log('resume failed ' + e));
    try {
      // a silent looping page-audio element keeps iOS playing sound even with the silent switch on, and unlocks the music elements
      keep = new Audio(SILENT); keep.loop = true; keep.play().catch(() => {});
      for (let i = 0; i < 3; i++) {
        const a = new Audio(SILENT); a.loop = false;
        const slot = { el: a, id: 0, gain: null };
        try { const src = c.createMediaElementSource(a); slot.gain = c.createGain(); src.connect(slot.gain); slot.gain.connect(master); } catch (e) { log('media source failed ' + e); }
        a.addEventListener('error', () => {
          complain('music element error code ' + (a.error && a.error.code) + ' ' + (a.error && a.error.message || '') + ' src ' + String(a.src).slice(0, 30));
          // code 4: this browser cannot play the file (Ogg Vorbis before Safari 17.4). Play the track through the built-in decoder instead.
          const v = slot.id ? voices.get(slot.id) : null;
          if (a.error && a.error.code === 4 && a.src !== SILENT && v && v.args && !v.dec && !v.dead) { useJsOgg('music element'); const ar = v.args; slot.id = 0; A.play.apply(null, ar); }
        });
        a.play().then(() => a.pause()).catch(() => {});
        pool.push(slot);
      }
    } catch (e) {}
    unlocked = true; log('unlocked');
  }
  ['pointerup', 'touchend', 'click', 'keydown'].forEach((t) => addEventListener(t, unlock, true));
  // switching to another app: stop everything (music included) and pick it up again when the player comes back
  const held = [];
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      held.length = 0;
      pool.forEach((sl) => { if (!sl.el.paused) { held.push(sl.el); sl.el.pause(); } });
      if (keep) keep.pause();
      if (ctx) ctx.suspend();
    } else {
      if (ctx) ctx.resume();
      if (keep) keep.play().catch(() => {});
      held.forEach((el) => el.play().catch(() => {}));
      held.length = 0;
      // a play() right after coming back is still refused at times (iOS wants a moment, or a tap): try again shortly
      // after, and on every later tap (wake above), so the music is not silently gone until the next track
      setTimeout(resumeMusic, 300);
      setTimeout(resumeMusic, 1500);
    }
  });

  // iOS can silence everything with no message (seen on iOS 27 after entering a street: sound effects and music both stop, and flipping
  // "Other apps audio" and back brings them back). Either the audio context's clock stops, or the context is "interrupted". The flip makes
  // iOS take the audio session again, so do the same ourselves when the sound has stopped, and say so in the log (live logs keep errors).
  let lastKick = 0, lastT = -1, stalled = 0, nBad = 0;
  function complain(m) { log(m); if (nBad++ < 25) { try { console.error('TTA audio: ' + m); } catch (e) {} } }
  function kick(why) {
    const now = Date.now(); if (now - lastKick < 4000) return; lastKick = now;
    complain('recovering sound (' + why + '); context ' + (ctx && ctx.state) + ', session ' + (navigator.audioSession ? navigator.audioSession.state : 'none'));
    try { if (navigator.audioSession) { navigator.audioSession.type = mixOn ? 'auto' : 'ambient'; navigator.audioSession.type = mixOn ? 'ambient' : 'auto'; } } catch (e) {}
    if (ctx) ctx.resume().catch(() => {});
    if (keep) keep.play().catch(() => {});
    resumeMusic();
  }
  try { if (navigator.audioSession && navigator.audioSession.addEventListener) navigator.audioSession.addEventListener('statechange', () => { log('session ' + navigator.audioSession.state); if (navigator.audioSession.state === 'active' && unlocked && !document.hidden) kick('session active again'); }); } catch (e) {}
  setInterval(() => {
    if (!ctx || !unlocked || document.hidden) { lastT = -1; stalled = 0; return; }
    const t = ctx.currentTime, advanced = lastT < 0 || t - lastT > 0.5;
    lastT = t;
    if (ctx.state !== 'running' || !advanced) { if (++stalled >= 2) kick(ctx.state !== 'running' ? 'context ' + ctx.state : 'audio clock stopped'); }
    else stalled = 0;
  }, 2000);

  // A voice whose end event never came (the context was suspended when it finished, or the browser dropped the event) would sit in
  // the map forever, its gain node still on the mixer; enough of those and every mix slows down. Sweep voices that should have
  // ended, and ones that never got anything to play (a failed read or decode). Music is left out: it is bounded by the element
  // pool and stopped by the game.
  setInterval(() => {
    if (!ctx) return;
    const nowT = ctx.currentTime, nowMs = Date.now();
    voices.forEach((v, id) => {
      if (v.dead) { voices.delete(id); return; }
      if (v.music) {         // music is bounded by the element pool and stopped by the game; only drop one that never started at all
        if (!v.el && !v.dec && !v.slot && nowMs - v.created > 30000) voices.delete(id);
        return;
      }
      if (v.endsAt != null && nowT > v.endsAt + 2) { log('sweeping a sound that never ended ' + id); stopVoice(id); return; }
      if (!v.src && !v.gain && nowMs - v.created > 30000) voices.delete(id);
    });
  }, 5000);
  // Never more voices at once than this: over the cap, the oldest short sounds are stopped first (see A.play)
  const VOICES_MAX = 64;

  // Ogg Vorbis for browsers that cannot play it. Safari before 17.4 (iPhones on iOS 16 and 17.0-17.3) refuses every one of the game's sounds, so
  // those players hear nothing. Such a browser is found out the first time it refuses a file; from then on a small WebAssembly decoder
  // (tta-vorbis.js, libvorbis) does the decoding: short sounds become Web Audio buffers as before, music is decoded a few seconds ahead of
  // the play position and queued, so a whole track is never held in memory. Add ?jsogg=1 to the page address to force this path.
  let jsOgg = false, nativeOk = false;
  try { if (/[?&]jsogg=1/.test(location.search)) jsOgg = true; } catch (e) {}
  let vorbisP = null;
  function vorbisLib() {
    if (!vorbisP) vorbisP = new Promise((res, rej) => {
      const s = document.createElement('script'); s.src = 'tta-vorbis.js?v=1';
      s.onload = () => { const L = window['ogg-vorbis-decoder']; if (L && L.OggVorbisDecoder) res(L); else rej(new Error('decoder missing')); };
      s.onerror = () => rej(new Error('decoder did not load'));
      document.head.appendChild(s);
    });
    vorbisP.catch(() => { vorbisP = null; });
    return vorbisP;
  }
  function useJsOgg(why) {
    if (jsOgg) return;
    jsOgg = true; complain('this browser cannot play Ogg Vorbis (' + why + '): using the built-in decoder');
    vorbisLib().catch(() => {});
  }
  const isOgg = (ab) => ab.byteLength > 4 && new Uint8Array(ab, 0, 4).join() === '79,103,103,83';     // "OggS"
  let sfxDec = null, sfxQ = Promise.resolve();
  // a whole short sound -> an AudioBuffer (decoded one at a time on one shared decoder)
  function jsDecode(ab) {
    const job = sfxQ.then(async () => {
      if (!sfxDec) { const L = await vorbisLib(); const d = new L.OggVorbisDecoder(); await d.ready; sfxDec = d; }
      const r = await sfxDec.decodeFile(new Uint8Array(ab));
      await sfxDec.reset();
      if (!r || !r.samplesDecoded || !r.channelData.length) throw new Error('nothing decoded');
      const b = context().createBuffer(r.channelData.length, r.samplesDecoded, r.sampleRate);
      r.channelData.forEach((ch, i) => b.getChannelData(i).set(ch));
      return b;
    });
    sfxQ = job.catch(() => { sfxDec = null; });
    return job;
  }
  A.jsogg = { decode: jsDecode, force: () => { jsOgg = true; } };      // (for tests)

  // music: decode ~3 seconds of the file at a time and queue it a few seconds ahead of what is playing
  const CHUNK = 48 * 1024, AHEAD = 6;
  async function jsMusic(v, path, vol, loop, offset) {
    const c = context(); if (!c) return;
    const ab = await fileBuffer(path); if (v.dead) return;
    const u8 = new Uint8Array(ab);
    const L = await vorbisLib(); if (v.dead) return;
    const dec = new L.OggVorbisDecoder(); await dec.ready; if (v.dead) { dec.free(); return; }
    v.dec = dec; v.srcs = new Set();
    const g = c.createGain(); g.gain.value = v.vol; g.connect(master); v.gain = g;
    let pos = 0, nextT = 0, skip = Math.max(0, offset || 0), eof = false, plays = 0, busy = false;
    const queue = (r) => {
      let n = r.samplesDecoded; if (!n || !r.channelData.length) return;
      let chans = r.channelData;
      if (skip > 0) {                                  // start part-way into the track
        const drop = Math.min(n, Math.floor(skip * r.sampleRate)); skip -= drop / r.sampleRate;
        if (drop >= n) return;
        chans = chans.map((ch) => ch.subarray(drop)); n -= drop;
      }
      const b = c.createBuffer(chans.length, n, r.sampleRate);
      chans.forEach((ch, i) => b.getChannelData(i).set(ch));
      const s = c.createBufferSource(); s.buffer = b; s.connect(g);
      const t = Math.max(nextT, c.currentTime + 0.05); s.start(t); nextT = t + b.duration;
      v.srcs.add(s); s.onended = () => { v.srcs.delete(s); if (eof && !v.srcs.size && !v.dead && voices.get(v.id) === v) voices.delete(v.id); };
      v.ended = nextT;
    };
    async function pump() {
      if (v.dead || busy) return; busy = true;
      try {
        while (!v.dead && !eof && (nextT - c.currentTime) < AHEAD) {
          if (pos < u8.length) { const r = await dec.decode(u8.subarray(pos, pos + CHUNK)); pos += CHUNK; if (!v.dead) queue(r); }
          else {
            const r = await dec.flush(); if (!v.dead) queue(r);
            if (loop && ++plays < 100000 && !v.dead) { await dec.reset(); pos = 0; skip = 0; }
            else eof = true;
          }
        }
      } catch (e) { complain('music decode failed ' + path + ' ' + e); v.dead = true; }
      busy = false;
      if (!v.dead && !eof) v.timer = setTimeout(pump, 400);
    }
    log('music (decoder) ' + path.slice(path.lastIndexOf('/') + 1) + ' loop ' + !!loop);
    pump();
  }

  function bytes(path) { return window.FS.readFile(path); }
  const lazy = (path) => !!(window.tta && window.tta.lazyHas && window.tta.lazyHas(path));     // low-memory mode: this file stays in the saved pack, not in memory
  // the file's bytes as an ArrayBuffer (a promise: a lazy file is read from the saved pack)
  function fileBuffer(path) {
    if (lazy(path)) return window.tta.lazyBlob(path).then((b) => b.arrayBuffer());
    return new Promise((res) => { const u8 = bytes(path); res(u8.buffer.slice(u8.byteOffset, u8.byteOffset + u8.byteLength)); });
  }
  function decode(path) {
    if (bufs.has(path)) { const b = bufs.get(path); bufs.delete(path); bufs.set(path, b); return Promise.resolve(b); }
    if (pend.has(path)) return pend.get(path);
    const c = context(); if (!c) return Promise.resolve(null);
    const p = new Promise((res) => {
      fileBuffer(path).then((ab) => start(ab), (e) => { log('read failed ' + path + ' ' + (e && e.message)); pend.delete(path); res(null); });
      function start(ab) {
      const done = (b) => {
        pend.delete(path);
        if (b) { bufs.set(path, b); decoded++; bufBytes += b.length * b.numberOfChannels * 4; while (bufBytes > cap() && bufs.size > 1) { const k = bufs.keys().next().value; const o = bufs.get(k); bufs.delete(k); bufBytes -= o.length * o.numberOfChannels * 4; evicted++; } }
        res(b || null);
      };
      const viaJs = (buf) => jsDecode(buf).then(done, (e) => { complain('built-in decoder failed ' + path + ' ' + (e && e.message)); done(null); });
      if (jsOgg && isOgg(ab)) { viaJs(ab); return; }
      const spare = (!nativeOk && isOgg(ab)) ? ab.slice(0) : null;       // decodeAudioData takes the original away; keep a copy in case the browser refuses it
      const failed = (e) => { if (spare) { useJsOgg('decodeAudioData: ' + (e && e.message)); viaJs(spare); } else { log('decode failed ' + path + ' ' + (e && e.message)); done(null); } };
      try { const r = c.decodeAudioData(ab, (b) => { nativeOk = true; done(b); }, failed); if (r && r.catch) r.catch(() => {}); }
      catch (e) { failed(e); }
      }
    });
    pend.set(path, p); return p;
  }
  A.prep = function (path, isLong) { if (!isLong) decode(path); };

  function stopVoice(id) {
    const v = voices.get(id); if (!v) return;
    v.dead = true; voices.delete(id);
    if (v.timer) clearTimeout(v.timer);
    if (v.srcs) { v.srcs.forEach((s) => { try { s.onended = null; s.stop(); } catch (e) {} }); v.srcs.clear(); }
    if (v.dec) { try { v.dec.free(); } catch (e) {} v.dec = null; }
    try { if (v.src) { v.src.onended = null; v.src.stop(); } } catch (e) {}
    try { if (v.gain) v.gain.disconnect(); } catch (e) {}
    if (v.el) { try { v.el.pause(); } catch (e) {} v.slot.id = 0; }
  }
  A.stop = function (id) { stopVoice(id); };
  A.vol = function (id, vol) {
    const v = voices.get(id); if (!v) return;
    v.vol = vol;                                    // remembered too: a sound still being decoded or loaded gets it when it starts
    if (v.gain) v.gain.gain.value = vol;
    // a music element without a gain node in the mixer (this browser would not give it one) is turned by its own volume
    if (v.slot) { if (v.slot.gain) v.slot.gain.gain.value = vol; else if (v.slot.el) v.slot.el.volume = Math.max(0, Math.min(1, vol)); }
  };

  // the page address of a music file (a promise: a lazy file is a slice of the saved pack, read from disk as it plays)
  function blobUrl(path) {
    let u = urls.get(path);
    if (!u) {
      u = (lazy(path) ? window.tta.lazyBlob(path) : Promise.resolve(new Blob([bytes(path)], { type: 'audio/ogg' }))).then((b) => URL.createObjectURL(b));
      urls.set(path, u);
      u.catch(() => urls.delete(path));
      if (urls.size > 4) { const k = urls.keys().next().value; const old = urls.get(k); urls.delete(k); old.then((x) => URL.revokeObjectURL(x), () => {}); }
    }
    return u;
  }
  A.play = function (id, path, vol, loop, offset, isLong) {
    stopVoice(id);
    const v = { dead: false, id, args: [id, path, vol, loop, offset, isLong], created: Date.now(), music: !!isLong, loop: !!loop, vol };
    voices.set(id, v);
    // the number of voices must never grow without bound (every re-entered battle or street used to add a few that never went away)
    if (voices.size > VOICES_MAX) {
      const shorts = [...voices.values()].filter((x) => !x.music).sort((a, b) => a.created - b.created);
      for (let i = 0; i < shorts.length && voices.size > VOICES_MAX; i++) stopVoice(shorts[i].id);
    }
    if (isLong && jsOgg) {                       // this browser cannot play Ogg Vorbis: decode it ourselves
      jsMusic(v, path, vol, loop, offset).catch((e) => complain('music failed ' + path + ' ' + e));
      return;
    }
    if (isLong) {
      const slot = pool.find((s) => !s.id) || pool[0];
      if (!slot) { log('no audio element'); return; }
      if (slot.id) stopVoice(slot.id);
      slot.id = id; v.slot = slot; v.el = slot.el;
      const tp = performance.now(), short = path.slice(path.lastIndexOf('/') + 1);
      log('music play ' + short + (lazy(path) ? ' (read from the saved pack)' : ' (from memory)') + ' loop ' + !!loop);
      blobUrl(path).then((url) => {
        if (v.dead || slot.id !== id) return;             // the game stopped or replaced it while the file was being read
        try {
          const el = slot.el; el.src = url; el.loop = !!loop; if (slot.gain) slot.gain.gain.value = v.vol; else el.volume = Math.max(0, Math.min(1, v.vol));
          // the music only starts once its header has loaded; if the game stopped (or replaced) it before then, do not start it late,
          // or it plays on with nobody to stop it (Field Office music running on under the elevator music)
          const go = () => { if (v.dead || slot.id !== id) return; try { if (offset > 0) el.currentTime = offset; } catch (e) {} el.play().then(() => log('music started ' + short + ' after ' + Math.round(performance.now() - tp) + ' ms'), (e) => complain('music play blocked: ' + e)); };
          if (el.readyState >= 1) go(); else el.addEventListener('loadedmetadata', go, { once: true });
        } catch (e) { complain('music failed ' + e); }
      }, (e) => complain('music read failed ' + path + ' ' + (e && e.message)));
      return;
    }
    const c = context(); if (!c) return;
    decode(path).then((b) => {
      if (v.dead || voices.get(id) !== v) return;
      if (!b) { voices.delete(id); return; }              // could not be read or decoded: do not keep a voice that will never end
      const src = c.createBufferSource(); src.buffer = b; src.loop = !!loop;
      const g = c.createGain(); g.gain.value = v.vol; src.connect(g); g.connect(master);
      v.src = src; v.gain = g;
      src.onended = () => { if (voices.get(id) === v) voices.delete(id); try { g.disconnect(); } catch (e) {} };
      const off = Math.min(offset || 0, Math.max(0, b.duration - 0.01));
      if (!src.loop) v.endsAt = c.currentTime + (b.duration - off);       // (for the sweep above, in case the end event never comes)
      try { src.start(0, off); } catch (e) { log('start failed ' + e); }
    });
  };
  setTimeout(() => log('ready; ogg vorbis: ' + (new Audio().canPlayType('audio/ogg; codecs="vorbis"') || 'no')), 1500);
})();
