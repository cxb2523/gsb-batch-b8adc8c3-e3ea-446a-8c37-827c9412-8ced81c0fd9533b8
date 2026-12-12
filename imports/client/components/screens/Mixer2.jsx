import { withTracker } from 'meteor/react-meteor-data';
import { Meteor } from 'meteor/meteor'

import { Tones } from '/imports/api/tones.js';
import { Sounds } from '/imports/api/sounds.js';
import { Songs } from '/imports/api/songs.js';

import React from 'react';
import styled from 'styled-components';

import MixTable from '../mixer/MixTable';
import SoundPush from '../sound/SoundPush.jsx';

class MixerScreen2 extends React.Component {
  // The sounds of the currently selected song, resolved from the reactive
  // props (never by mutating nextState in a lifecycle hook).
  getSongSounds() {
    const selectedSong = this.props.songs.find(song => song.selected)
    if (!selectedSong || !Array.isArray(selectedSong.sounds)) return []
    const byId = {}
    this.props.sounds.forEach(sound => { byId[sound._id] = sound })
    return selectedSong.sounds
      .map(id => byId[id])
      .filter(Boolean)
  }

	render() {
    const songSounds = this.getSongSounds()

		return (
      <div className="Mixer2">
        <SoundsPushs>
          {songSounds.map(sound =>
            <SoundPush key={`${sound._id}-songSound`} sound={sound} type="songSound"/>
          )}
        </SoundsPushs>
        <MixTable />
      </div>
    )
  }
}

// CSS

const SoundsPushs = styled.div`
  display: flex;
  flex-wrap: wrap;
  // justify-content: space-between;
  flex-direction: row;
`;


//
// DATA CONTAINER (METEOR)
//

export default withTracker(props => {
  Meteor.subscribe('sounds');
  Meteor.subscribe('songs');
  Meteor.subscribe('tones');
  return {
    songs: Songs.find({}, { sort: { createdAt: -1 } }).fetch(),
    sounds: Sounds.find({}, { sort: { createdAt: -1 } }).fetch(),
    tones: Tones.find({}, { sort: { createdAt: -1 } }).fetch()
  };
})(MixerScreen2);
