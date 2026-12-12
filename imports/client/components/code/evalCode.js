import { filter } from 'lodash'
import { prepareCode } from './prepareCode'

import Tone from 'tone';
import teoria from 'teoria'

// User snippets reference the bare globals `Tone` (and occasionally `teoria`).
// The evaluated function is compiled inside this module scope where the imports
// are available to a direct eval, but publishing them on the global object as
// well keeps every evaluation path (and tooling bundles) consistent.
if (typeof globalThis !== 'undefined') {
  globalThis.Tone = Tone;
  globalThis.teoria = teoria;
}
if (typeof window !== 'undefined') {
  window.Tone = Tone;
  window.teoria = teoria;
}

const RESULT_CONTRACT_ERROR = 'EDITOR RESULT ERROR => the code should contain one c(code) var';

// Snapshot the Transport scheduled-event ids so that code which schedules
// events directly via `Tone.Transport.schedule(...)` without exposing a `c`
// variable still yields a stoppable identity (the returned numeric id).
const snapshotTransportEventIds = () => {
  const scheduled = Tone.Transport && Tone.Transport._scheduledEvents;
  if (!scheduled) return new Set();
  return new Set(Object.keys(scheduled));
};

const diffNewTransportEvents = before => {
  const scheduled = Tone.Transport && Tone.Transport._scheduledEvents;
  if (!scheduled) return [];
  return Object.keys(scheduled)
    .filter(id => !before.has(id))
    .map(id => Number(id))
    .filter(id => Number.isFinite(id));
};

export let evalCode = (code) => {

  let prepared;
  try {
    prepared = prepareCode(code)
  } catch (e) {
    return { status: 'err', body: `EDITOR SYNTAX ERROR => ${e && e.message ? e.message : e}` }
  }

  if (!prepared) {
    return { status: 'err', body: 'EDITOR SYNTAX ERROR => could not parse the code' }
  }

  const beforeEvents = snapshotTransportEventIds()

  try {
    let result = eval(`(function self(){${prepared}}())`);

    if (!result || typeof result !== 'object') return { status: 'err', body: RESULT_CONTRACT_ERROR }

    // Fallback: no explicit `c` root but the snippet scheduled Transport
    // events itself. Adopt the freshly created event id(s) as the root so the
    // engine can clear them on replace/mute/delete instead of leaking.
    if (!result.c) {
      const newEventIds = diffNewTransportEvents(beforeEvents)
      if (newEventIds.length === 1) result.c = newEventIds[0]
      else if (newEventIds.length > 1) result.c = newEventIds
    }

    if (!result.c) return { status: 'err', body: RESULT_CONTRACT_ERROR }
    if (!result.e) return { status: 'err', body: RESULT_CONTRACT_ERROR }

    if (result.o && result.o.vars) {
      let error = { status: 'err', body: 'EDITOR RESULT ERROR => each result.o.vars structure should be [NAMEVAR, VAR, MINVAL, MAXVAL]' }
      if (filter(result.o.vars, v => v instanceof Array).length !== result.o.vars.length) return error
    }

    return { status: 'ok', body: result }

  } catch (e) {
    let error = `EDITOR SYNTAX ERROR => ${e.message}`
    return {status: 'err', body: error}
  }
}
