// The desk's preview of the picture going out: a small copy of each frame, drawn at the
// output's own shape inside the preview (letterboxed), with a tag in the corner saying
// where the picture goes, and a standing line over it whenever the picture is not going
// out. A drag or a scroll on the picture turns and zooms the hidden page's camera.
import { pictureBox, shareOf, shareOnPicture } from './letterbox.js';

// How long the app may go without reporting on the output before the desk says it has
// gone quiet, in ms. The app reports about once a second.
export const FACTS_SILENT_MS = 2000;
// How often the desk looks for that silence, in ms.
const SILENCE_CHECK_MS = 500;
// The output's shape until the app first says what it is.
const FIRST_SHAPE = { width: 1920, height: 1080 };

const $ = (id) => document.getElementById(id);

// What the picture goes out through on this system: Syphon on a Mac, Spout on Windows.
export const senderKind = (userAgent = '') => (/Windows/.test(userAgent) ? 'spout' : 'syphon');

// The sender's name as it is written in a sentence.
export const senderName = (sender) => (sender === 'spout' ? 'Spout' : 'Syphon');

// The projector as the tag says it, with the frames a second it puts on its screen.
function projectorText(projector) {
  if (!projector) return 'projector off';
  const on = projector.label ? `projector on "${projector.label}"` : 'projector on';
  return Number.isFinite(projector.fps) ? `${on} ${projector.fps} fps` : on;
}

// The corner tag, from the app's facts: { size, name, fps, projector }, or null before
// any. `projector` is null, or { id, label, fps } with the rate it shows frames at.
export function tagText(facts, sender) {
  if (!facts?.size) return `out: ${sender}, waiting for the app`;
  return `out: ${sender} "${facts.name}" ${facts.size.width}×${facts.size.height} ${facts.fps} fps · ${projectorText(facts.projector)}`;
}

// The words over the preview when the picture is not going out: for the output's
// `failure` ({ kind, detail } or null), or for an app that has gone `silent`. '' for none.
export function standingText({ failure, silent = false, sender = 'syphon' }) {
  if (failure) {
    const why = failure.detail ? ` (${failure.detail})` : '';
    const words = {
      binding: `${senderName(sender)} could not be loaded${why}`,
      sender: `${senderName(sender)} would not take the picture${why}`,
      crashed: `The output page has crashed${why}`,
      stalled: `The output page has stopped drawing${why}`,
      dropping: `Every frame is being dropped${why}`,
    };
    return `${words[failure.kind] ?? `The output has failed${why}`}, so the picture is not going out.`;
  }
  if (silent) return `No word from the app about the output for more than ${FACTS_SILENT_MS / 1000} s, so the picture may not be going out.`;
  return '';
}

// `desktop` is the app's `pulsrDesktop`. Returns `{ facts(facts) }`, to be handed each
// report on the output as it comes.
export function createPreview({ desktop, sender }) {
  const surface = $('preview');
  const canvas = $('preview-picture');
  const context = canvas.getContext('2d');
  const tag = $('preview-tag');
  const standing = $('standing');
  const restart = $('restart');

  // Until the app's first report, the tag names what the picture will go out through here.
  tag.textContent = tagText(null, sender);

  let shape = FIRST_SHAPE;
  let lastFacts = null;
  let factsAt = performance.now();
  let silent = false;

  // The canvas is laid over the part of the preview the picture takes.
  function place() {
    const box = { width: surface.clientWidth, height: surface.clientHeight };
    if (box.width === 0 || box.height === 0) return;
    const picture = pictureBox(box, shape);
    Object.assign(canvas.style, {
      left: `${picture.left}px`,
      top: `${picture.top}px`,
      width: `${picture.width}px`,
      height: `${picture.height}px`,
    });
  }
  new ResizeObserver(place).observe(surface);

  // Frames come about as often as the output draws; only the newest is drawn, once a frame.
  let latest = null;
  desktop.onPreview((frame) => {
    if (!latest) requestAnimationFrame(draw);
    latest = frame;
  });
  function draw() {
    const frame = latest;
    latest = null;
    if (!frame?.data || !(frame.width > 0) || !(frame.height > 0)) return;
    if (canvas.width !== frame.width || canvas.height !== frame.height) {
      canvas.width = frame.width;
      canvas.height = frame.height;
    }
    const pixels = new Uint8ClampedArray(frame.data.buffer, frame.data.byteOffset, frame.width * frame.height * 4);
    context.putImageData(new ImageData(pixels, frame.width, frame.height), 0, 0);
  }

  function showStanding() {
    const text = standingText({ failure: lastFacts?.failure ?? null, silent, sender });
    $('standing-text').textContent = text;
    standing.hidden = text === '';
    tag.classList.toggle('failing', text !== '');
  }

  setInterval(() => {
    const now = performance.now() - factsAt > FACTS_SILENT_MS;
    if (now === silent) return;
    silent = now;
    showStanding();
  }, SILENCE_CHECK_MS);

  restart.addEventListener('click', async () => {
    restart.disabled = true;
    try {
      // A restart that fails is reported in the facts that follow, as any failure is.
      await desktop.restartOutput();
    } catch {
      // Nothing to add: the standing line stays up and the button can be pressed again.
    } finally {
      restart.disabled = false;
    }
  });

  // ---- the camera, through the hidden page ------------------------------------------

  // Where a pointer event is in the preview, and how big the preview is, in CSS pixels.
  function at(event) {
    const rect = surface.getBoundingClientRect();
    return { point: { x: event.clientX - rect.left, y: event.clientY - rect.top }, box: { width: rect.width, height: rect.height } };
  }

  // The pointer and button of a drag under way, which goes on past the preview's edge
  // because the preview holds the pointer until it is let go.
  let held = null;
  surface.addEventListener('pointerdown', (event) => {
    if (held || event.target.closest('#standing')) return;
    const { point, box } = at(event);
    const share = shareOnPicture(point, box, shape);
    if (!share) return;
    event.preventDefault();
    held = { pointer: event.pointerId, button: event.button };
    surface.setPointerCapture(event.pointerId);
    desktop.drag({ type: 'down', x: share.x, y: share.y, button: event.button, deltaX: 0, deltaY: 0 });
  });
  surface.addEventListener('pointermove', (event) => {
    if (held?.pointer !== event.pointerId) return;
    const { point, box } = at(event);
    const share = shareOf(point, box, shape);
    if (share) desktop.drag({ type: 'move', x: share.x, y: share.y, button: held.button, deltaX: 0, deltaY: 0 });
  });
  function letGo(event) {
    if (held?.pointer !== event.pointerId) return;
    const { point, box } = at(event);
    const share = shareOf(point, box, shape) ?? { x: 0.5, y: 0.5 };
    desktop.drag({ type: 'up', x: share.x, y: share.y, button: held.button, deltaX: 0, deltaY: 0 });
    held = null;
  }
  surface.addEventListener('pointerup', letGo);
  surface.addEventListener('pointercancel', letGo);
  surface.addEventListener('lostpointercapture', letGo);
  // The right button pans the camera; it opens no menu here.
  surface.addEventListener('contextmenu', (event) => event.preventDefault());
  // Each wheel step is passed on as it comes; the hidden page's camera smooths it.
  surface.addEventListener('wheel', (event) => {
    const { point, box } = at(event);
    const share = shareOnPicture(point, box, shape);
    if (!share) return;
    event.preventDefault();
    desktop.drag({ type: 'wheel', x: share.x, y: share.y, button: 0, deltaX: event.deltaX, deltaY: event.deltaY });
  }, { passive: false });

  return {
    facts(facts) {
      factsAt = performance.now();
      silent = false;
      lastFacts = facts;
      const next = facts?.size;
      if (next?.width > 0 && next?.height > 0 && (next.width !== shape.width || next.height !== shape.height)) {
        shape = { width: next.width, height: next.height };
        place();
      }
      tag.textContent = tagText(facts, sender);
      showStanding();
    },
  };
}
