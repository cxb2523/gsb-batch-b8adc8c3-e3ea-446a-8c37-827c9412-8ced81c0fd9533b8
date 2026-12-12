// Legacy facade. All sound lifecycle ownership now lives in ./engine.js;
// this module keeps the historical `updateSound` / `removeSound` entry points
// (and the `window.tones` registry, which the engine initialises) so existing
// callers and tooling keep working.
import { soundEngine } from './engine';

export { soundEngine } from './engine';

// Create or replace the single active voice for `sound._id`.
// Returns { status: 'ok' } or { status: 'err', body } like the old API.
export let updateSound = (sound /*, props */) => soundEngine.applySound(sound);

// Stop and release the voice belonging to the given sound (document or id).
export let removeSound = sound => soundEngine.removeSound(sound);

export default soundEngine;
