import type { AudioManager } from '@bash-fighter/audio';

/** Unlocks audio on the first user gesture anywhere on the page
 * (autoplay policy); safe to call init multiple times. */
export function unlockAudioOnFirstGesture(audio: AudioManager): void {
  window.addEventListener(
    'pointerdown',
    () => {
      audio.initOnGesture();
      // Autoplay decision: the lobby loop starts right on this same first
      // gesture, not behind a further explicit "play music" click. A
      // browser already refuses to make sound before any gesture, so this
      // satisfies that policy for free; requiring a *second*, dedicated
      // click on top would mean most visitors -- who gesture once by
      // clicking straight into a match -- never hear it at all, which
      // defeats the point of the player's request. The two things that
      // keep this honest: it only ever starts unmuted for a visitor whose
      // own persisted mute preference is already "on" (see AudioManager's
      // isMuted default and initOnGesture), and pauseLobbyMusic below
      // guarantees it never survives into an actual match.
      audio.startLobbyMusic();
    },
    { once: true },
  );
}

// Pre-match lobby music is owned entirely by screen state, never by sim
// state -- see the presentation-only rule in packages/audio/src/index.ts.
// Both call sites are a single line so it is obvious nothing here reads
// or writes anything simulation-related.
export function pauseLobbyMusic(audio: AudioManager): void {
  audio.stopLobbyMusic();
}
export function resumeLobbyMusic(audio: AudioManager): void {
  audio.startLobbyMusic();
}
