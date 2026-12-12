import { Meteor } from 'meteor/meteor';
import { each } from 'lodash';

import { soundEngine } from './engine';

// ---------------------------------------------------------------------------
// Best-effort mirror of the live engine channels into the `tones` Meteor
// collection. The mixer UI no longer reads this collection for its data
// (the engine is authoritative and synchronous), but keeping one plain
// document per soundId preserves the cross-screen/websocket design and gives
// any external observer a consistent, serializable view.
//
// Drag updates are debounced per sound so a fast knob gesture produces at
// most one write per interval; structural changes write/remove immediately.
// Every timer is tracked and cancelled on teardown so long sessions never
// accumulate pending timers.
// ---------------------------------------------------------------------------

const MIRROR_DEBOUNCE_MS = 120;
const timers = new Map(); // soundId -> timeout handle
let started = false;

const toPlainChannel = channel => ({
  soundId: channel.soundId,
  name: channel.name,
  // Plain serializable tuples: [name, { value, persistedValue }, min, max,
  // step, init]. `persistedValue` mirrors the live value for legacy readers.
  vars: channel.vars.map(variable => [
    variable.name,
    { value: variable.value, persistedValue: variable.value },
    variable.min,
    variable.max,
    variable.step,
    variable.init,
  ]),
  mirroredAt: new Date(),
});

const upsertChannel = channel => {
  try {
    Meteor.call('tones.replaceForSound', toPlainChannel(channel));
  } catch (e) {
    // Mirroring must never affect the audio path.
  }
};

const removeMirror = soundId => {
  try {
    Meteor.call('tones.removeFromSoundId', soundId);
  } catch (e) {
    // ignore
  }
};

const scheduleUpsert = soundId => {
  if (timers.has(soundId)) clearTimeout(timers.get(soundId));
  const handle = setTimeout(() => {
    timers.delete(soundId);
    const channel = soundEngine.getChannels().find(c => c.soundId === soundId);
    if (channel) upsertChannel(channel);
  }, MIRROR_DEBOUNCE_MS);
  timers.set(soundId, handle);
};

const cancelPending = soundId => {
  if (timers.has(soundId)) {
    clearTimeout(timers.get(soundId));
    timers.delete(soundId);
  }
};

export const startToneMirror = () => {
  if (started) return;
  started = true;

  soundEngine.subscribe(event => {
    if (!event || !event.type) return;

    if (event.type === 'applied') {
      cancelPending(event.soundId);
      const channel = soundEngine.getChannels().find(c => c.soundId === event.soundId);
      if (channel) upsertChannel(channel);
    } else if (event.type === 'param') {
      scheduleUpsert(event.soundId);
    } else if (event.type === 'removed' || event.type === 'deleted' || event.type === 'muted') {
      cancelPending(event.soundId);
      removeMirror(event.soundId);
    }
  });

  // Initial consistency for channels that already exist.
  each(soundEngine.getChannels(), upsertChannel);
};

export const stopToneMirror = () => {
  each(Array.from(timers.keys()), cancelPending);
  started = false;
};

export default startToneMirror;
