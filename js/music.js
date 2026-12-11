// js/music.js: music while you play, from the player's own songs. The files stay on the player's computer: the browser
// reads them in place and nothing is uploaded or copied anywhere.
//   - Chrome / Edge: pick a folder (showDirectoryPicker). The folder is remembered (IndexedDB); on the next visit the
//     browser either still allows it (Chrome's "allow on every visit") or asks once with one click.
//   - Safari / Firefox: pick a folder through a file input (webkitdirectory). Browsers do not let a page remember it, so
//     it is picked again on each visit.
//   - Phones (no folder picking): pick songs (several at once).
// Modes: 'one' (repeat this song), 'order' (the folder's order, then from the top), 'shuffle' (every song once per
// round, in a random order, then a new round). Music has its own volume and play / pause; the Sound button only
// mutes the game's sound effects.

import { Save } from './save.js';

export const AUDIO_EXT = /\.(mp3|m4a|aac|wav|ogg|oga|opus|flac|webm)$/i;
export const MODES = ['one', 'order', 'shuffle'];
export const MODE_LABEL = { one: 'Repeat one', order: 'In order', shuffle: 'Shuffle' };
const MAX_TRACKS = 2000, MAX_DEPTH = 4;
export const trackName = file => String(file || '').replace(/^.*[\\/]/, '').replace(AUDIO_EXT, '');

// Which song comes next. Pure (no audio, no DOM), so it can be tested on its own.
export class Playlist {
  constructor(count = 0, rand = Math.random) { this.rand = rand; this.reset(count); }
  reset(count) {
    this.count = count;
    this.current = -1;
    this.played = new Set();      // songs already played in this shuffle round (the current one included)
    this.history = [];            // what played before, for "previous"
  }
  start(i) {
    if (this.current >= 0 && this.current !== i) this.history.push(this.current);
    if (this.history.length > 200) this.history.shift();
    this.current = i;
    this.played.add(i);
    return i;
  }
  // the next song: after one ends (ended = true) or when the player skips (ended = false)
  next(mode, ended = false) {
    const n = this.count;
    if (!n) return -1;
    if (this.current < 0) return this.start(mode === 'shuffle' ? Math.floor(this.rand() * n) : 0);
    if (mode === 'one' && ended) return this.current;                    // repeat this song (skipping still moves on)
    if (mode === 'shuffle') {
      let pool = [];
      for (let i = 0; i < n; i++) if (!this.played.has(i)) pool.push(i);
      if (!pool.length) {                                                 // the round is over: a new round
        this.played.clear();
        for (let i = 0; i < n; i++) if (i !== this.current || n === 1) pool.push(i);   // never the same song twice in a row
      }
      return this.start(pool[Math.floor(this.rand() * pool.length)]);
    }
    return this.start((this.current + 1) % n);
  }
  // "previous": the song that played before this one (or this one again from the start when there is none)
  prev() {
    if (!this.count) return -1;
    if (!this.history.length) return this.current;
    this.current = this.history.pop();
    this.played.add(this.current);
    return this.current;
  }
}

/* ---------- the remembered folder (Chrome / Edge): one FileSystemDirectoryHandle in IndexedDB ---------- */
const DB = 'skybreak', STORE = 'music';
function idb() {
  return new Promise((ok, bad) => {
    if (typeof indexedDB === 'undefined') { bad(new Error('no IndexedDB')); return; }
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE);
    r.onsuccess = () => ok(r.result);
    r.onerror = () => bad(r.error);
  });
}
async function idbDo(mode, fn) {
  const db = await idb();
  return new Promise((ok, bad) => {
    const tx = db.transaction(STORE, mode);
    const req = fn(tx.objectStore(STORE));
    tx.oncomplete = () => { db.close(); ok(req && req.result); };
    tx.onerror = () => { db.close(); bad(tx.error); };
  });
}
const saveHandle = h => idbDo('readwrite', s => s.put(h, 'folder')).catch(() => {});
const loadHandle = () => idbDo('readonly', s => s.get('folder')).catch(() => null);

async function scanDir(dir, out, depth = 0, path = '') {
  if (depth > MAX_DEPTH || out.length >= MAX_TRACKS) return;
  const entries = [];
  for await (const e of dir.values()) entries.push(e);
  entries.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
  for (const e of entries) {
    if (out.length >= MAX_TRACKS) return;
    if (e.kind === 'file' && AUDIO_EXT.test(e.name)) out.push({ name: trackName(e.name), path: path + e.name, handle: e });
    else if (e.kind === 'directory') await scanDir(e, out, depth + 1, path + e.name + '/');
  }
}

export const Music = {
  tracks: [],                 // [{ name, path, file? , handle? }]
  list: new Playlist(),
  folder: '',                 // the folder's name, for the "24 songs from Gaming" line
  state: 'none',              // 'none' | 'ready' | 'allow' (Chrome remembered the folder but wants a click) | 'again' (pick it again)
  audio: null,
  handle: null,
  url: null,
  fails: 0,
  listeners: [],

  canPickFolder() { return typeof globalThis.showDirectoryPicker === 'function'; },
  settings() { return Save.data.music || (Save.data.music = { mode: 'shuffle', vol: 0.6, playing: false, had: false }); },
  onChange(fn) { this.listeners.push(fn); },
  emit() { for (const f of this.listeners) { try { f(); } catch {} } },
  playing() { return !!(this.audio && !this.audio.paused && this.list.current >= 0); },
  nowName() { const t = this.tracks[this.list.current]; return t ? t.name : ''; },

  ensureAudio() {
    if (this.audio || typeof Audio === 'undefined') return this.audio;
    const a = this.audio = new Audio();
    a.preload = 'auto';
    a.volume = this.settings().vol;
    a.onended = () => this.play(this.list.next(this.settings().mode, true));
    a.onerror = () => {                         // a file the browser can't play: skip it (and stop if none play)
      if (++this.fails >= Math.min(this.tracks.length, 8)) { this.fails = 0; this.emit(); return; }
      this.play(this.list.next(this.settings().mode === 'one' ? 'order' : this.settings().mode));
    };
    a.onplaying = () => { this.fails = 0; this.emit(); };
    a.onpause = () => this.emit();
    return a;
  },

  // on load: the folder Chrome remembered, if any
  async init() {
    if (!this.canPickFolder()) { if (this.settings().had) { this.state = 'again'; this.emit(); } return; }
    const h = await loadHandle();
    if (!h) { if (this.settings().had) { this.state = 'again'; this.emit(); } return; }
    this.handle = h; this.folder = h.name;
    let perm = 'prompt';
    try { perm = await h.queryPermission({ mode: 'read' }); } catch {}
    if (perm === 'granted') await this.useHandle(h, this.settings().playing);
    else { this.state = 'allow'; this.emit(); }
  },
  // Chrome: one click to let the game read the remembered folder again
  async allow() {
    if (!this.handle) return;
    let perm = 'denied';
    try { perm = await this.handle.requestPermission({ mode: 'read' }); } catch {}
    if (perm === 'granted') await this.useHandle(this.handle, true);
  },
  // the "Choose music folder" button. Returns false when the page has to use the file input instead.
  async pickFolder() {
    if (!this.canPickFolder()) return false;
    let h;
    try { h = await globalThis.showDirectoryPicker({ id: 'skybreak-music', mode: 'read' }); } catch { return true; }   // (cancelled)
    this.handle = h;
    await saveHandle(h);
    await this.useHandle(h, true);
    return true;
  },
  async useHandle(h, autoplay) {
    const out = [];
    try { await scanDir(h, out); } catch { this.state = 'allow'; this.emit(); return; }
    this.load(out, h.name, autoplay);
  },
  // songs from the file input (a folder in Safari / Firefox, or songs picked on a phone)
  fromFiles(files) {
    const list = [...(files || [])].filter(f => AUDIO_EXT.test(f.name) || /^audio\//.test(f.type || ''));
    list.sort((a, b) => (a.webkitRelativePath || a.name).localeCompare(b.webkitRelativePath || b.name, undefined, { numeric: true }));
    const top = list[0] && list[0].webkitRelativePath ? list[0].webkitRelativePath.split('/')[0] : '';
    this.handle = null;
    this.load(list.slice(0, MAX_TRACKS).map(f => ({ name: trackName(f.name), path: f.webkitRelativePath || f.name, file: f })), top, true);
  },
  load(tracks, folder, autoplay) {
    this.stop();
    this.tracks = tracks;
    this.folder = folder || '';
    this.list.reset(tracks.length);
    this.state = tracks.length ? 'ready' : 'none';
    if (tracks.length) { this.settings().had = true; Save.write(); }
    this.emit();
    if (tracks.length && autoplay) this.play(this.list.next(this.settings().mode));
  },

  async play(i) {
    const t = this.tracks[i];
    const a = this.ensureAudio();
    if (!t || !a) return;
    let file = t.file;
    if (!file && t.handle) { try { file = await t.handle.getFile(); } catch { file = null; } }
    if (!file) { a.onerror && a.onerror(); return; }
    if (this.url) URL.revokeObjectURL(this.url);
    this.url = URL.createObjectURL(file);
    a.src = this.url;
    a.loop = this.settings().mode === 'one';
    this.setPlaying(true);
    try { await a.play(); } catch { this.waitForInput(); }    // no click yet (autoplay rules): start on the first input
    this.emit();
  },
  waitForInput() {
    if (this.waiting || typeof addEventListener !== 'function') return;
    this.waiting = true;
    const go = () => {
      this.waiting = false;
      for (const ev of ['pointerdown', 'keydown', 'touchend']) removeEventListener(ev, go, true);
      if (this.settings().playing && this.audio && this.audio.paused) this.audio.play().catch(() => {});
    };
    for (const ev of ['pointerdown', 'keydown', 'touchend']) addEventListener(ev, go, true);
  },
  setPlaying(on) { if (this.settings().playing !== on) { this.settings().playing = on; Save.write(); } },
  toggle() {
    if (!this.tracks.length) return;
    const a = this.ensureAudio();
    if (this.list.current < 0) { this.play(this.list.next(this.settings().mode)); return; }
    if (a.paused) { this.setPlaying(true); a.play().catch(() => this.waitForInput()); }
    else { this.setPlaying(false); a.pause(); }
    this.emit();
  },
  next() { if (this.tracks.length) this.play(this.list.next(this.settings().mode)); },
  prev() {
    if (!this.tracks.length) return;
    if (this.audio && this.audio.currentTime > 3) { this.audio.currentTime = 0; return; }   // like any player: restart first
    this.play(this.list.prev());
  },
  stop() {
    if (this.audio) { this.audio.pause(); this.audio.removeAttribute('src'); }
    if (this.url) { URL.revokeObjectURL(this.url); this.url = null; }
  },
  setMode(m) {
    if (!MODES.includes(m)) return;
    this.settings().mode = m; Save.write();
    if (this.audio) this.audio.loop = m === 'one';
    this.emit();
  },
  setVol(v) {
    v = Math.max(0, Math.min(1, Number(v) || 0));
    this.settings().vol = v; Save.commit();
    if (this.audio) this.audio.volume = v;
    this.emit();
  },
};
