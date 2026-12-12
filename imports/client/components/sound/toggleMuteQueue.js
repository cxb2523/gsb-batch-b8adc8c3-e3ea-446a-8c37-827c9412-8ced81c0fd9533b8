import { Meteor } from 'meteor/meteor';

// Per-sound FIFO queue for mute toggles.
//
// The server `sounds.toggleMute` method is a read-modify-write flip; firing
// many clicks concurrently can let two calls read the same `muted` value and
// collapse two toggles into one. Serializing the calls per sound id (each
// next call is sent only after the previous one was acknowledged) makes fast
// click bursts produce the intended final state. The engine then reconciles
// every committed state and always keeps at most one voice per identity.

const queues = new Map(); // soundId -> Promise of the latest queued tail

export const toggleSoundMute = soundId => {
  if (!soundId) return Promise.resolve();

  const previous = queues.get(soundId) || Promise.resolve();

  const run = previous.then(() => new Promise(resolve => {
    let settled = false;
    let safetyTimer = null;
    const done = () => {
      if (settled) return;
      settled = true;
      if (safetyTimer) clearTimeout(safetyTimer);
      resolve();
    };
    try {
      Meteor.call('sounds.toggleMute', soundId, done);
    } catch (e) {
      done();
    }
    // Safety net: never let a missing callback stall the queue forever.
    safetyTimer = setTimeout(done, 5000);
  }));

  const tail = run.catch(() => undefined);
  queues.set(soundId, tail);

  tail.then(() => {
    if (queues.get(soundId) === tail) queues.delete(soundId);
  });

  return run;
};

export default toggleSoundMute;
