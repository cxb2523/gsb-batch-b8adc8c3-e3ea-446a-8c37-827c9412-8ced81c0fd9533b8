import React from 'react';

import MixTable from '../mixer/MixTable';

// The mixer screen renders the engine-backed MixTable, which itself subscribes
// to the sound engine. The global soundSync (started from client/main.jsx)
// keeps the Sounds collection reconciled regardless of the current route.
class MixerScreen extends React.Component {
	render() {
		return (
      <MixTable />
    )
  }
}

export default MixerScreen;
