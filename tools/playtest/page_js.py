"""JavaScript run inside the game page. Read-only: it never touches game state."""

# Installed before the app loads. Records the camera the renderer actually drew
# on every animation frame: [time_ms, centerX, centerY, scale, renderer_id].
# A new renderer_id means a new match started.
SAMPLER = """
(() => {
  const pt = window.__pt = { frames: [], ids: new WeakMap(), nextId: 1 };
  const loop = (t) => {
    const r = window.__debugRenderer;
    const c = r && r.lastCamera;
    if (c) {
      if (!pt.ids.has(r)) pt.ids.set(r, pt.nextId++);
      pt.frames.push([t, c.centerX, c.centerY, c.scale, pt.ids.get(r)]);
    }
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
})();
"""

# One poll: match state (via window.__debugMatchState), the last camera, which
# full-screen panels are visible, and the camera frames recorded since the last poll.
POLL = """
() => {
  const r = window.__debugRenderer;
  const cam = r && r.lastCamera;
  const canvas = document.querySelector('canvas');
  const panels = ['match-overlay', 'win-screen', 'timed-brawl-end-screen', 'waiting-screen',
    'start-screen', 'leave-prompt', 'exit-intent', 'character-select', 'replay-screen'];
  const visible = panels.filter((id) => {
    const el = document.getElementById(id);
    if (!el || el.classList.contains('hidden')) return false;
    const box = el.getBoundingClientRect();
    const style = getComputedStyle(el);
    return box.width > 0 && box.height > 0 && style.display !== 'none' && style.visibility !== 'hidden';
  });
  return {
    now: performance.now(),
    state: window.__debugMatchState ? window.__debugMatchState() : null,
    cam: cam ? { x: cam.centerX, y: cam.centerY, scale: cam.scale } : null,
    rid: r && window.__pt ? window.__pt.ids.get(r) || null : null,
    view: canvas ? { w: canvas.clientWidth, h: canvas.clientHeight } : null,
    panels: visible,
    frames: window.__pt ? window.__pt.frames.splice(0) : [],
  };
}
"""

# Touch controls: drive the on-screen stick and buttons with real PointerEvents.
TOUCH_STICK = """
([dir]) => {
  const base = document.querySelector('.touch-stick-base');
  const box = base.getBoundingClientRect();
  const cx = box.left + box.width / 2, cy = box.top + box.height / 2;
  const fire = (type, x) => base.dispatchEvent(new PointerEvent(type, {
    pointerId: 100, pointerType: 'touch', bubbles: true, clientX: x, clientY: cy }));
  window.__ptStick = window.__ptStick || false;
  if (dir === 0) { if (window.__ptStick) fire('pointerup', cx); window.__ptStick = false; return; }
  if (!window.__ptStick) { fire('pointerdown', cx); window.__ptStick = true; }
  fire('pointermove', cx + dir * 50);
}
"""

TOUCH_BUTTON = """
([name, down, pointerId]) => {
  const btn = document.querySelector(`.touch-btn-${name}`);
  if (!btn) return;
  const box = btn.getBoundingClientRect();
  btn.dispatchEvent(new PointerEvent(down ? 'pointerdown' : 'pointerup', {
    pointerId, pointerType: 'touch', bubbles: true,
    clientX: box.left + box.width / 2, clientY: box.top + box.height / 2 }));
}
"""

# Blank-canvas check on a screenshot: how many distinct coarse colours it has.
DISTINCT_COLOURS = """
async (b64) => {
  const img = new Image();
  img.src = 'data:image/png;base64,' + b64;
  await img.decode();
  const c = document.createElement('canvas');
  c.width = 48; c.height = 27;
  const ctx = c.getContext('2d');
  ctx.drawImage(img, 0, 0, 48, 27);
  const d = ctx.getImageData(0, 0, 48, 27).data;
  const seen = new Set();
  for (let i = 0; i < d.length; i += 4) seen.add((d[i] >> 4) + ',' + (d[i + 1] >> 4) + ',' + (d[i + 2] >> 4));
  return seen.size;
}
"""
