import { Meteor } from 'meteor/meteor'

import { Tones } from '/imports/api/tones';
import { Sounds } from '/imports/api/sounds';

import { soundEngine } from '../player/engine';
import { rewriteParamInits } from './paramCodeRewriter';

Meteor.subscribe('tones');
Meteor.subscribe('sounds');

// Persist a map of paramName -> currentValue into the sound's code init slots
// and ask the server to save it. The reactive code update then re-evaluates the
// same sound identity and the engine restores these values from the rewritten
// init slots (and/or its session value memory), so user tweaks never snap
// back to the initial tuple value.
export let saveParamsToCode = (soundId, valuesByName) => {
  let sound;
  try {
    sound = Sounds.findOne(soundId)
  } catch (e) {
    sound = null
  }
  if (!sound) {
    console.warn('saveParamsToCode: sound not found', soundId)
    return null
  }

  let newCode = rewriteParamInits(sound.code, valuesByName || {})

  if (newCode !== sound.code) {
    Meteor.call('sounds.updateCode', soundId, newCode)
  }
  return newCode
}

// Compatibility wrapper for the previous MixTable signature
// (soundId, toneId). Values are read from the live engine (authoritative),
// not from a serialized Mongo tone document.
export let updateParamsInCode = (soundId, toneId) => {
  console.log(soundId, toneId)

  const channel = soundEngine.getChannels().find(c => c.soundId === soundId)
  const values = {}
  if (channel) {
    channel.vars.forEach(variable => {
      values[variable.name] = variable.value
    })
  }
  return saveParamsToCode(soundId, values)
}

export { rewriteParamInit, rewriteParamInits } from './paramCodeRewriter';
