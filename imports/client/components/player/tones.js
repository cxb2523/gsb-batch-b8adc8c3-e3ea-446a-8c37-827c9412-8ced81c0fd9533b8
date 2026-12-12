import Tone from 'tone';
import { each, isFunction, isNumber } from 'lodash';

// ---------------------------------------------------------------------------
// Low level Tone lifecycle helpers.
//
// The sound engine (see ./engine.js) is the single owner of every live voice.
// These helpers are side-effect free apart from the Tone graph they are handed:
// starting/stopping/disposing a voice is always synchronous and deterministic
// so that rapid edit/mute/delete cycles can never leave a previous voice
// scheduled or sounding (the old code deferred dispose by one Transport tick
// and could stack callbacks across fast operations).
// ---------------------------------------------------------------------------

export let getToneType = tone => {
  if (typeof tone === 'number') return 'transport-event';
  if (Array.isArray(tone)) return 'transport-events';
  if (typeof tone === 'object' && tone !== null) return 'loop';

  return false;
};

const safeCall = (fn, context, label) => {
  if (!isFunction(fn)) return undefined;
  try {
    return fn.call(context);
  } catch (e) {
    console.log(`${label} error: ${e && e.message ? e.message : e}`);
    return undefined;
  }
};

// Stop the root voice without disposing it.
//  - a number (or array of numbers) is a Transport event id created inside the
//    user code via Tone.Transport.schedule(...)
//  - an object is usually a Tone.Loop / Tone.Event-like voice with stop()
export let stopRootTone = tone => {
  if (tone === null || tone === undefined) return;
  const type = getToneType(tone);

  if (type === 'transport-event') {
    safeCall(() => Tone.Transport.clear(tone), Tone.Transport, 'Tone.Transport.clear');
    return;
  }
  if (type === 'transport-events') {
    each(tone, id => safeCall(() => Tone.Transport.clear(id), Tone.Transport, 'Tone.Transport.clear'));
    return;
  }
  if (type === 'loop') {
    // Stop first so no further callbacks are scheduled, then release.
    safeCall(() => tone.stop && tone.stop(), tone, 'tone.stop');
  }
};

// Fully stop + dispose a root voice (kept as the historical helper name).
export let stopTone = tone => {
  if (tone === null || tone === undefined) return;
  const type = getToneType(tone);

  if (type === 'transport-event' || type === 'transport-events') {
    stopRootTone(tone);
    return;
  }

  if (type === 'loop') {
    stopRootTone(tone);
    safeCall(() => tone.dispose && tone.dispose(), tone, 'tone.dispose');
  }
};

// Start a root voice. Numeric transport events are already live because the
// user code scheduled them while being evaluated.
export let startTone = tone => {
  const type = getToneType(tone);
  if (type === 'loop') {
    safeCall(() => tone.start && tone.start(0), tone, 'tone.start');
  }
};

// Dispose a list of objects declared by the user code. References are
// de-duplicated (the root voice is usually also present in `elements`) and
// every dispose is isolated so one bad node cannot abort the rest.
export let disposeAll = objects => {
  if (!objects) return;
  const seen = new Set();
  each(objects, obj => {
    if (obj === null || obj === undefined) return;
    if (typeof obj !== 'object' && typeof obj !== 'function') return;
    if (seen.has(obj)) return;
    seen.add(obj);
    if (isFunction(obj.dispose)) {
      safeCall(() => obj.dispose(), obj, 'dispose');
    }
  });
};

// Dispose the whole voice: root first (stop + dispose), then every declared
// element. Single de-duplicated pass avoids double-dispose errors.
export let disposeVoice = record => {
  if (!record) return;
  const root = record.tone;
  stopRootTone(root);
  const list = [root];
  if (Array.isArray(record.elementsToDispose)) list.push(...record.elementsToDispose);
  disposeAll(list);
};

// Read the current numeric value represented by one option tuple:
//   [NAME, TARGET, MIN, MAX, STEP, INIT]
// TARGET is typically a Tone.Param/Signal (`.value`), a Tone node with a
// param property (`target[name].value`), or a plain numeric property.
export let readTupleValue = v => {
  if (!Array.isArray(v)) return undefined;
  const name = v[0];
  const target = v[1];
  const init = v[5];

  if (isNumber(init)) return init;
  if (target) {
    if (isNumber(target.value)) return target.value;
    if (isNumber(target[name])) return target[name];
    if (target[name] && isNumber(target[name].value)) return target[name].value;
  }
  return undefined;
};

const isObjectLike = value => value !== null && (typeof value === 'object' || typeof value === 'function');

// Write a numeric value into the live target of one option tuple, supporting
// all the shapes the example code uses. Returns true when the write landed.
// Never throws: a tuple whose second slot captured a primitive number (e.g.
// `['attack', synth.envelope.attack, ...]` where the property is a plain
// number) cannot be written back through that primitive and is reported as a
// no-op instead of crashing the reconciliation.
export let applyVarTarget = (target, name, value) => {
  if (target === null || target === undefined || !isNumber(value)) return false;

  // Tone.Param / Tone.Signal-like: assignment to `.value` is the live path.
  if (isObjectLike(target) && isFunction(target.setValueAtTime) && 'value' in target) {
    target.value = value;
    return true;
  }
  // A Tone node exposing the named param, e.g. tuple target is `synth` and
  // `synth.frequency` is a Tone.Param.
  if (isObjectLike(target) && target[name] && isFunction(target[name].setValueAtTime) && 'value' in target[name]) {
    target[name].value = value;
    return true;
  }
  // Owner-object + plain numeric property convention, e.g.
  // ['attack', synth.envelope, 0.001, 1, 0.001, 0.01] where
  // synth.envelope.attack is a plain number read by the envelope on trigger.
  if (isObjectLike(target) && isNumber(target[name])) {
    target[name] = value;
    return true;
  }
  // A plain config object carrying the named numeric property.
  if (isObjectLike(target) && typeof target[name] === 'number') {
    target[name] = value;
    return true;
  }
  // Last resort: a `.value` numeric field on an object target.
  if (isObjectLike(target) && isNumber(target.value)) {
    target.value = value;
    return true;
  }
  return false;
};

// When a tuple's second slot is a primitive captured by value (the user wrote
// the numeric property directly, e.g. `synth.envelope.attack`), try to recover
// the owning object from the declared elements of the voice so the write can
// still reach the live graph. Returns { target, name } or null.
export let findNumericOwner = (name, captured, elements) => {
  if (!isNumber(captured) || !Array.isArray(elements)) return null;
  const candidates = [];
  each(elements, el => {
    if (isObjectLike(el)) candidates.push(el);
    // Also scan one level of nested node objects (synth.envelope, etc.).
    if (isObjectLike(el)) {
      each(Object.keys(el), key => {
        const sub = el[key];
        if (isObjectLike(sub) && !isFunction(sub)) candidates.push(sub);
      });
    }
  });
  for (let i = 0; i < candidates.length; i += 1) {
    const owner = candidates[i];
    try {
      if (isNumber(owner[name]) && owner[name] === captured) {
        return { target: owner, name };
      }
    } catch (e) { /* ignore inaccessible props */ }
  }
  return null;
};

// Apply the init value (tuple slot 5) of every option var to its live target.
// Kept for compatibility with the original module API.
export let initTonesModifiers = vars => {
  each(vars, v => {
    if (!Array.isArray(v)) return;
    const name = v[0];
    const target = v[1];
    const init = v[5];
    if (isNumber(init)) applyVarTarget(target, name, init);
  });
};
