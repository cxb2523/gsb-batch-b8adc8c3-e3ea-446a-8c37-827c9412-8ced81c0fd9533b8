import React from 'react';
import { Meteor } from 'meteor/meteor';
import { render } from 'react-dom';

import { BrowserRouter } from 'react-router-dom'

import RouterWrapper from '/imports/client/router/Router.jsx';
import { startSoundSync } from '/imports/client/components/player/soundSync';

const AppWrapper = () => (
  <BrowserRouter>
    <RouterWrapper />
  </BrowserRouter>
)

Meteor.startup(() => {
  // Own the sound identity lifecycle app-wide, independent of the route that
  // happens to be mounted (editor vs mixer screens).
  startSoundSync();

  render(<AppWrapper />, document.getElementById('render-target'));
});
