import { withTracker } from 'meteor/react-meteor-data';
import { Meteor } from 'meteor/meteor'
import { Sounds } from '/imports/api/sounds.js';
import { Songs } from '/imports/api/songs.js';

import React from 'react';

import AddSound from '../sound/AddSound.jsx';
import Sound from '../sound/Sound.jsx';

import AddSong from '../AddSong.jsx';
import Song from '../Song.jsx';

import Bpm from '../Bpm.jsx';
import Editor from '../editor/Editor.jsx';
import Player from '../player/Player.jsx';
import Explorer from '../explorer/Explorer.jsx';
// import Explorer from '../explorer/Explorer2.jsx';

// import styled from 'styled-components';
import * as css from '/imports/client/components/css/styles.js'

export class MainScreen extends React.Component {

  // Resolve the sounds belonging to the selected song from the reactive
  // props. Returns [] when no song exists/selected instead of throwing.
  getSongSounds() {
    const selectedSong = this.props.songs.find(song => song.selected)
    if (!selectedSong || !Array.isArray(selectedSong.sounds)) return []
    const byId = {}
    this.props.sounds.forEach(sound => { byId[sound._id] = sound })
    return selectedSong.sounds.map(id => byId[id]).filter(Boolean)
  }

	render() {
    const songSounds = this.getSongSounds()

		return (
      <div className="MainsScreen">
        <css.Panel w={23}>
          <Bpm />
          <p> SOUNDS SONG </p>
          <ul>
            {songSounds.map(sound => {
                return <Sound key={`${sound._id}-songSound`} sound={sound} type="songSound"/>
              }
            )}
          </ul>

          <p> SONGS </p>
          <ul>
            {this.props.songs.map(song =>
              <Song key={song._id} song={song} />
            )}
          </ul>
          <AddSong />
        </css.Panel>

        <css.Panel w={48}>
          <Editor
            sound={this.props.selectedSound} />

          <Player />
        </css.Panel>

        <css.Panel w={23}>
          <Explorer />
          <AddSound />
        </css.Panel>
      </div>
    )
  }
}

//
// DATA CONTAINER (METEOR)
//

export default withTracker(props => {
  Meteor.subscribe('sounds');
  Meteor.subscribe('songs');
  return {
    sounds: Sounds.find({}, { sort: { createdAt: -1 } }).fetch(),
    songs: Songs.find({}, { sort: { createdAt: -1 } }).fetch(),
    selectedSound: Sounds.findOne({selected: true})
  };
})(MainScreen);
