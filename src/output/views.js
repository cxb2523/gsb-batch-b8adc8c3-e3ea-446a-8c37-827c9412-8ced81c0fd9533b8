// What the page draws, by where it is. The desktop app's output page is drawn hidden and
// sends each frame it paints to other software, and it paints only what it draws.

// What a frozen frame draws:
// - 'capture': the look, once, into a held copy that is then shown. The output page does
//   this on its first frozen frame, and again after a resize;
// - 'show': the held copy alone. The output page has to keep painting, or its picture
//   stops going out, and drawing the look again would move feedback filters and the camera
//   on, so it shows the same frame, pixel for pixel;
// - 'redraw': the look again, as it was held. The single window does this after a resize
//   wipes its canvas;
// - 'nothing': the single window's canvas keeps the held picture by itself.
export function frozenDraw({ output, held, resized }) {
  if (output) return held && !resized ? 'show' : 'capture';
  return resized ? 'redraw' : 'nothing';
}

// The views of the output page: 'waiting' until a sound is chosen, then 'live' while it plays
// and 'stopped' once it has stopped. The single window's are 'cover', 'intro', 'asking',
// 'live' and 'stopped'.

// What the ridge moves to:
// - 'heard': the sound that is playing;
// - 'quiet': nothing, so it lies flat;
// - 'made': the made-up signal, which the single window's cover and introduction move to.
//   The output page never draws it, so that nobody takes it for real sound and misses a
//   problem with their audio.
export function whatDraws({ output, playing, view }) {
  if (playing) return 'heard';
  if (output || view === 'stopped') return 'quiet';
  return 'made';
}

// Whether the ridge is up on its own, where blackout, freeze and the camera work. The output
// page has no cover or introduction, so its picture is on stage from the start.
export function onStageIn({ output, view }) {
  return output || view === 'live' || view === 'stopped';
}

// Whether a change of view from `was` to `view` lifts blackout and freeze. In the single
// window a picture blacked out or held belongs to the music it was held over, so leaving
// the ridge on its own, or the music stopping, lets go of it. On the output page they are
// the performer's to lift: a stop, or a file that ends, leaves them on.
export function letsGoOfHeld({ output, was, view }) {
  if (output) return false;
  return !onStageIn({ output, view }) || (was === 'live' && view !== 'live');
}

// Whether auto mode counts towards its next change. The output page counts in every view,
// since nothing is counted in silence anyway; the single window counts only while live.
export function autoCountsIn({ output, view }) {
  return output || view === 'live';
}
