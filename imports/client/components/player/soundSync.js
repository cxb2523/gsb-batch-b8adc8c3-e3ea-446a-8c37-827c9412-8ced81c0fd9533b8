import { Meteor } from 'meteor/meteor';
import { Tracker } from 'meteor/tracker';
import Tone from 'tone';

import { Sounds } from '/imports/api/sounds';

import { soundEngine } from './engine';
import { startToneMirror } from './toneMirror';

// ---------------------------------------------------------------------------
// Application-level wiring: reactively reconcile the Sound collection with
// the singleton engine. This is started once from the client entry point and
// is independent of any React route, so editing on /main and mixing on
// /mixer (including a client-side navigation that unmounts the Player route)
// share the same identity-owned voices.
// ---------------------------------------------------------------------------

let syncStarted = false;
let transportStarted = false;
let soundsComputation = null;
let resumeListenersAttached = false;

// Tone's Transport is app-global: start it once and never stop it when a
// route component unmounts, otherwise navigating from the editor to the mixer
// would silence every voice. Browsers may keep the AudioContext suspended
// until a gesture; resume on the first pointer/key interaction.
export const ensureTransportRunning = () => {
  if (transportStarted) return;
  transportStarted = true;

  try {
    if (typeof window !== 'undefined') window.Tone = Tone;
    Tone.context.latencyHint = 'interactive';
    Tone.Transport.loopEnd = '2m';
    Tone.Transport.loop = true;
    Tone.Transport.start('+0.1');
  } catch (e) {
    console.warn('Tone Transport start failed:', e);
  }

  const resume = () => {
    try {
      if (Tone.context && typeof Tone.context.resume === 'function') {
        Tone.context.resume();
      }
      if (Tone.Transport.state !== 'started') {
        Tone.Transport.start('+0.1');
      }
    } catch (e) {
      // ignore autoplay/resume errors; the next gesture retries
    }
  };

  if (typeof window !== 'undefined' && !resumeListenersAttached) {
    resumeListenersAttached = true;
    window.addEventListener('pointerdown', resume, true);
    window.addEventListener('keydown', resume, true);
  }
};

export const startSoundSync = () => {
  if (syncStarted) return;
  syncStarted = true;

  try { Meteor.subscribe('sounds'); } catch (e) { /* subscription may already exist */ }
  try { Meteor.subscribe('tones'); } catch (e) { /* ignore */ }

  ensureTransportRunning();
  startToneMirror();

  // Reconcile whenever the Sounds collection changes (insert/update/remove).
  // The engine itself diffs the code+mute signature per identity, so unrelated
  // field updates (selection, name, tags) never rebuild a voice.
  soundsComputation = Tracker.autorun(() => {
    let sounds = [];
    try {
      sounds = Sounds.find({}, { sort: { createdAt: 1 } }).fetch();
    } catch (e) {
      sounds = Sounds.find().fetch();
    }
    soundEngine.reconcile(sounds);
  });

  return soundsComputation;
};

// Exposed for tests / HMR-style teardown.
export const stopSoundSync = () => {
  if (soundsComputation) {
    soundsComputation.stop();
    soundsComputation = null;
  }
  syncStarted = false;
};

export default startSoundSync;
