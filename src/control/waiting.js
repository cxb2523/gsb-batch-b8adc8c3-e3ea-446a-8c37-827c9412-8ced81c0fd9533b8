// Changes asked for from outside that wait for the next frame. A fader or a sequencer can
// send far more messages than there are frames to show them in, and each change of a
// setting is work for the whole page, so only the newest of each kind is kept: one value
// for a setting, one look.

export function createWaiting() {
  const kept = new Map();

  // Keeps `change` as the newest under `key`, behind everything that came before it.
  function put(key, change) {
    kept.delete(key);
    kept.set(key, change);
  }

  // What is waiting, in the order each last came, leaving nothing behind.
  function take() {
    const all = [...kept.values()];
    kept.clear();
    return all;
  }

  return { put, take, get size() { return kept.size; } };
}
