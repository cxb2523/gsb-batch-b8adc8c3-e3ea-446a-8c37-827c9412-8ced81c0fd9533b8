import { Meteor } from 'meteor/meteor';
import { Mongo } from 'meteor/mongo';
import { check } from 'meteor/check';

import {each} from 'lodash';

export const Tones = new Mongo.Collection('tones');

if (!Meteor.isServer) return false

Meteor.publish('tones', () => Tones.find())

Meteor.methods({
  'tones.insert'(tone) {
    Tones.insert(tone);
  },

  // Replace the (at most one) mirrored tone document for a sound identity.
  // The client mirror sends plain serializable channel snapshots.
  'tones.replaceForSound'(tone) {
    check(tone, Object);
    check(tone.soundId, String);

    Tones.remove({ soundId: tone.soundId });
    return Tones.insert(tone);
  },

  'tones.removeFromSoundId'(soundId) {
    check(soundId, String);
    Tones.remove({soundId: soundId});
  },

  'tones.removeAll'() {
    Tones.remove({});
  },

  'tones.update'(tone) {
    Tones.update(tone._id, { $set: tone })
  }
});
