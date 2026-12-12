import React from 'react';

import styled from 'styled-components';

import { soundEngine } from './engine';
import { startSoundSync } from './soundSync';

// Player no longer diffs props itself: the global soundSync reconciles the
// whole Sounds collection with the identity-owned engine. This component only
// ensures the sync is running on the editor route and surfaces the latest
// code evaluation error in the original status line.
export default class Player extends React.Component {

  constructor(props){
    super(props)
    this.state = {
      codeErrors: false
    }
    this.unsubscribe = null
  }

  componentDidMount () {
    // Idempotent: client/main.jsx already starts it at boot; this covers any
    // entry that mounts Player directly.
    startSoundSync()

    this.unsubscribe = soundEngine.subscribe(event => {
      if (!event) return
      if (event.type === 'error') {
        this.setState({ codeErrors: event.message || true })
      } else if (event.type === 'applied') {
        this.setState({ codeErrors: false })
      }
    })
  }

  componentWillUnmount () {
    if (this.unsubscribe) {
      this.unsubscribe()
      this.unsubscribe = null
    }
    // Intentionally do NOT stop Tone.Transport or the sound sync here: the
    // audio graph is application-global and must survive route changes so the
    // mixer route keeps controlling the same sounding voices.
  }

	render() {
    let errors = this.state.codeErrors ? this.state.codeErrors : 'no synthax error'

		return (
      <div>
        <Result error={this.state.codeErrors}> {errors} </Result>
      </div>

    )
  }
}

const Result = styled.p`
  color: ${props => props.error ? 'red' : 'green'};
`;
