import { each, find, clamp, isNumber } from 'lodash';

import { evalCode } from '../code/evalCode';
import { disposeVoice, applyVarTarget, readTupleValue, findNumericOwner } from './tones';

// ---------------------------------------------------------------------------
// SoundEngine
//
// The single runtime authority for "which voices are alive".
//
// Identity is the Meteor Sound `_id` (never the display name). For every
// existing, unmuted sound there is AT MOST one Voice in `registry` and one
// record in the `window.tones` array. Code edits replace the previous voice
// atomically (old one is stopped/disposed before the new one is created),
// mute tears the voice down, delete removes it and its remembered values,
// clone creates a brand new `_id` and therefore an independent voice.
//
// The engine has no React dependency and only touches Meteor through the
// optional evaluator injection, so the lifecycle invariants can be exercised
// in Node with a fake audio environment.
// ---------------------------------------------------------------------------

// The historical global list. It is always the exact set of active voice
// records and the SAME array reference for the whole page lifetime, so code
// (and automated checks) that read `window.tones` never see a stale copy.
const ACTIVE_TONES = [];

if (typeof window !== 'undefined') {
  window.tones = ACTIVE_TONES;
}

let voiceSerial = 0;

export function createSoundEngine(deps = {}) {
  const evaluate = deps.evaluate || evalCode;

  // soundId -> Voice (only currently sounding, unmuted, successfully evaluated)
  const registry = new Map();
  // soundId -> Map<paramName, number> : latest user values for this identity.
  // Survives code re-evaluation so live tweaks are not reset to the tuple
  // initial values; cleared when the sound identity is deleted.
  const rememberedValues = new Map();
  // soundId -> { message, key } : last evaluation failure and the code key it
  // belonged to, so an unchanged failing code is not re-evaluated on every
  // unrelated reactive refresh.
  const errors = new Map();

  const listeners = new Set();

  const emit = event => {
    each(Array.from(listeners), listener => {
      try {
        listener(event);
      } catch (e) {
        // A UI listener must never break the audio reconciliation.
        console.error('soundEngine listener error:', e);
      }
    });
  };

  const subscribe = listener => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  };

  // Remove every active record for a sound id (or only `record`). Used as a
  // defensive invariant guard so duplicate records can never accumulate.
  const removeRecords = (soundId, record) => {
    for (let i = ACTIVE_TONES.length - 1; i >= 0; i -= 1) {
      const candidate = ACTIVE_TONES[i];
      if (candidate.soundId === soundId && (!record || candidate === record)) {
        ACTIVE_TONES.splice(i, 1);
      }
    }
  };

  const teardownVoice = (voice, reason) => {
    if (!voice || voice.disposed) return;
    voice.disposed = true;
    voice.token += 1;

    if (voice.record) {
      // Synchronous stop + dispose of the root and every declared node.
      disposeVoice(voice.record);
      removeRecords(voice.soundId, voice.record);
    }
    if (registry.get(voice.soundId) === voice) {
      registry.delete(voice.soundId);
    }
    emit({ type: 'removed', soundId: voice.soundId, reason: reason || 'teardown' });
  };

  const normalizeVars = (options, soundId, elements) => {
    const rawVars = options && Array.isArray(options.vars) ? options.vars : [];
    const remembered = rememberedValues.get(soundId);
    const vars = [];

    each(rawVars, (tuple, index) => {
      if (!Array.isArray(tuple) || tuple.length < 2) return;
      const name = String(tuple[0]);
      const target = tuple[1];
      const min = isNumber(tuple[2]) ? tuple[2] : 0;
      const max = isNumber(tuple[3]) ? tuple[3] : 1;
      const step = isNumber(tuple[4]) ? tuple[4] : 0.01;
      const init = isNumber(tuple[5]) ? tuple[5] : readTupleValue(tuple);

      let current = isNumber(init) ? init : min;
      if (remembered && isNumber(remembered.get(name))) {
        current = remembered.get(name);
      }
      current = clamp(Number(current), min, max);

      // If the tuple captured a primitive numeric property directly
      // (['attack', synth.envelope.attack, ...]), recover the owning node so
      // live writes can reach the graph instead of mutating a primitive.
      let writeTarget = target;
      if (target === null || typeof target !== 'object') {
        const owner = findNumericOwner(name, target, elements);
        if (owner) writeTarget = owner.target;
      }

      vars.push({
        index,
        name,
        target,
        writeTarget,
        min,
        max,
        step,
        init: isNumber(init) ? init : current,
        currentValue: current,
      });
    });

    return vars;
  };

  const applyVarValues = voice => {
    each(voice.vars, variable => {
      applyVarTarget(variable.writeTarget, variable.name, variable.currentValue);
    });
  };

  // Apply one Sound document. Returns the evaluator result for callers that
  // want to surface syntax errors (the Player status line).
  const applySound = sound => {
    if (!sound || !sound._id) {
      return { status: 'err', body: 'EDITOR RESULT ERROR => missing sound id' };
    }

    const soundId = sound._id;
    const code = typeof sound.code === 'string' ? sound.code : '';
    const muted = Boolean(sound.muted);
    // The applied identity signature: only code/mute affect the voice graph.
    const key = `${code}\u0000${muted ? 'muted' : 'audible'}`;

    const existing = registry.get(soundId);

    // ---- Muted: make sure no voice remains, but keep parameter memory ----
    if (muted) {
      if (existing) teardownVoice(existing, 'mute');
      else removeRecords(soundId);
      errors.delete(soundId);
      emit({ type: 'muted', soundId });
      return { status: 'ok', muted: true };
    }

    // ---- Unmuted + unchanged code: just refresh metadata/name -----------
    if (existing && !existing.disposed && existing.key === key) {
      existing.name = sound.name;
      return { status: 'ok', voice: existing };
    }

    // ---- Failed evaluation of the exact same code: stay quiet ----------
    const cachedError = errors.get(soundId);
    if (!existing && cachedError && cachedError.key === key) {
      return { status: 'err', body: cachedError.message };
    }

    // ---- Replace the previous voice for this identity (at most one) -----
    // Tear the old graph down BEFORE evaluating the new code so that even a
    // syntax error in the new code can never leave the old voice audible.
    if (existing) teardownVoice(existing, 'replace');
    removeRecords(soundId); // defensive: never allow duplicate records

    const token = voiceSerial + 1;
    voiceSerial = token;

    let result;
    try {
      result = evaluate(code);
    } catch (e) {
      result = { status: 'err', body: `EDITOR EVAL ERROR => ${e && e.message ? e.message : e}` };
    }

    if (!result || result.status === 'err') {
      const message = (result && result.body) || 'EDITOR RESULT ERROR => invalid code';
      errors.set(soundId, { message, key });
      emit({ type: 'error', soundId, message });
      return { status: 'err', body: message };
    }

    const body = result.body || {};
    const record = {
      soundId,
      name: sound.name,
      tone: body.c,
      elementsToDispose: Array.isArray(body.e) ? body.e : [],
      options: body.o || null,
      serial: token,
    };

    const vars = normalizeVars(record.options, soundId, record.elementsToDispose);
    const voice = {
      soundId,
      name: sound.name,
      key,
      token,
      record,
      vars,
      status: 'active',
      disposed: false,
    };

    // Restore initial / remembered parameter values onto the fresh graph.
    try {
      applyVarValues(voice);
    } catch (e) {
      console.warn('soundEngine: failed to apply initial params', e);
    }

    // Start the root voice. Object roots are Tone voices with start();
    // numeric roots are Transport event ids already scheduled by the code.
    try {
      const root = record.tone;
      if (root !== null && typeof root === 'object' && typeof root.start === 'function') {
        root.start(0);
      }
    } catch (e) {
      const message = `VOICE START ERROR => ${e && e.message ? e.message : e}`;
      errors.set(soundId, { message, key });
      emit({ type: 'error', soundId, message });
    }

    registry.set(soundId, voice);
    ACTIVE_TONES.push(record);
    errors.delete(soundId);

    emit({ type: 'applied', soundId, voice });
    return { status: 'ok', voice, record };
  };

  // Reconcile the engine against the full current Sounds collection.
  // Sounds absent from the list (deleted) have their voices released.
  const reconcile = sounds => {
    const list = Array.isArray(sounds) ? sounds : [];
    const seen = new Set();
    const results = [];

    each(list, sound => {
      if (!sound || !sound._id || seen.has(sound._id)) return;
      seen.add(sound._id);
      results.push(applySound(sound));
    });

    each(Array.from(registry.keys()), soundId => {
      if (!seen.has(soundId)) {
        teardownVoice(registry.get(soundId), 'deleted');
        rememberedValues.delete(soundId);
        errors.delete(soundId);
        emit({ type: 'deleted', soundId });
      }
    });

    return results;
  };

  // Explicit removal by Sound document or id (used by the legacy facade and
  // any direct caller). Deleting the identity also drops remembered values.
  const removeSound = soundOrId => {
    const soundId = typeof soundOrId === 'string'
      ? soundOrId
      : (soundOrId && soundOrId._id);
    if (!soundId) return;

    const voice = registry.get(soundId);
    if (voice) teardownVoice(voice, 'delete');
    else removeRecords(soundId);

    rememberedValues.delete(soundId);
    errors.delete(soundId);
    emit({ type: 'deleted', soundId });
  };

  // Live knob update: write straight into the sounding Tone parameter and
  // remember the value for the next re-evaluation. No-op (never throws) for
  // identities that no longer exist, which keeps stale knobs safe.
  const setParameter = (soundId, name, value) => {
    const voice = registry.get(soundId);
    if (!voice || voice.disposed || voice.status !== 'active') return false;

    const variable = find(voice.vars, { name: String(name) });
    if (!variable) return false;

    const numeric = Number(value);
    if (!isNumber(numeric) || Number.isNaN(numeric)) return false;

    const clamped = clamp(numeric, variable.min, variable.max);
    variable.currentValue = clamped;

    let remembered = rememberedValues.get(soundId);
    if (!remembered) {
      remembered = new Map();
      rememberedValues.set(soundId, remembered);
    }
    remembered.set(variable.name, clamped);

    try {
      applyVarTarget(variable.writeTarget || variable.target, variable.name, clamped);
    } catch (e) {
      console.warn('soundEngine: setParameter failed', e);
      return false;
    }

    emit({ type: 'param', soundId, name: variable.name, value: clamped });
    return true;
  };

  // Snapshot used by the mixer UI: one channel per existing, unmuted sound
  // that currently has a live voice, with the current parameter values.
  const getChannels = () => Array.from(registry.values())
    .filter(voice => !voice.disposed && voice.status === 'active')
    .map(voice => ({
      soundId: voice.soundId,
      name: voice.name,
      serial: voice.token,
      vars: voice.vars.map(variable => ({
        name: variable.name,
        value: variable.currentValue,
        min: variable.min,
        max: variable.max,
        step: variable.step,
        init: variable.init,
      })),
    }));

  const getVoice = soundId => registry.get(soundId) || null;
  const getActiveRecords = () => ACTIVE_TONES.slice();
  const getActiveCount = () => registry.size;
  const getError = soundId => {
    const entry = errors.get(soundId);
    return entry ? entry.message : null;
  };
  const getRememberedValue = (soundId, name) => {
    const map = rememberedValues.get(soundId);
    return map ? map.get(String(name)) : undefined;
  };

  // Release everything (used by tests / full teardown).
  const disposeAllVoices = () => {
    each(Array.from(registry.values()), voice => teardownVoice(voice, 'dispose-all'));
    ACTIVE_TONES.length = 0;
    rememberedValues.clear();
    errors.clear();
    emit({ type: 'reset' });
  };

  return {
    applySound,
    reconcile,
    removeSound,
    setParameter,
    subscribe,
    getChannels,
    getVoice,
    getActiveRecords,
    getActiveCount,
    getError,
    getRememberedValue,
    disposeAllVoices,
    // Introspection handles for tests.
    _registry: registry,
    _rememberedValues: rememberedValues,
    _errors: errors,
  };
}

// Default singleton wired to the real code evaluator and the real Tone graph.
export const soundEngine = createSoundEngine();

export default soundEngine;
