import React from 'react';

import styled from 'styled-components';

import Knob from './knob/Knob';
import { soundEngine } from '../player/engine';
import { saveParamsToCode } from '../code/updateParamsInCode';

// Mixer channel table.
//
// The rows are NOT driven by the persisted `tones` collection: they come from
// the soundEngine snapshot, which contains exactly the currently existing and
// unmuted sounds that have a live voice. Row/knob keys are built from the
// sound _id + parameter name, so deleting a sound removes its whole channel
// and rebuilding a same-name sound gets a fresh identity and fresh knobs.
//
// The optional `tones` prop accepted by older screens is intentionally ignored:
// identity ownership lives in the engine now.
export default class MixTable extends React.Component {
  constructor(props) {
    super(props);
    this.state = {
      channels: soundEngine.getChannels(),
    };
    this.unsubscribe = null;
    this.rafHandle = null;
  }

  componentDidMount() {
    // Re-read on every engine mutation (applied / param / removed ...). The
    // snapshot is small (one channel per sound, a handful of vars each);
    // coalesce bursts of param events into one frame.
    this.unsubscribe = soundEngine.subscribe(() => {
      this.scheduleRefresh();
    });
  }

  componentWillUnmount() {
    if (this.unsubscribe) {
      this.unsubscribe();
      this.unsubscribe = null;
    }
    this.cancelRefresh();
  }

  scheduleRefresh = () => {
    if (typeof requestAnimationFrame !== 'function') {
      this.setState({ channels: soundEngine.getChannels() });
      return;
    }
    if (this.rafHandle !== null) return;
    this.rafHandle = requestAnimationFrame(() => {
      this.rafHandle = null;
      this.setState({ channels: soundEngine.getChannels() });
    });
  };

  cancelRefresh = () => {
    if (this.rafHandle !== null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(this.rafHandle);
    }
    this.rafHandle = null;
  };

  handleKnobChange = (soundId, name, value) => {
    // Synchronous write into the sounding Tone parameter + value memory;
    // returns false for stale rows whose sound was deleted, in which case the
    // UI simply no-ops instead of throwing.
    soundEngine.setParameter(soundId, name, value);
  };

  saveParamsTone = channel => {
    // Read the authoritative live snapshot (not React state, which may be
    // coalesced by one frame) so the very last drag value is persisted.
    const live = soundEngine.getChannels().find(c => c.soundId === channel.soundId) || channel;
    const values = {};
    live.vars.forEach(variable => {
      values[variable.name] = variable.value;
    });
    saveParamsToCode(channel.soundId, values);
  };

  render() {
    const channels = this.state.channels;

    return (
      <Table>
        {channels.map(channel => (
          <SoundMixer key={channel.soundId} data-sound-id={channel.soundId}>
            <SoundName>{channel.name}</SoundName>
            <div className="knobs-row">
              {channel.vars.map((variable, i) => (
                <Knob
                  key={`${channel.soundId}::${variable.name}::${i}`}
                  name={variable.name}
                  value={variable.value}
                  min={variable.min}
                  max={variable.max}
                  step={variable.step}
                  initVal={variable.init}
                  onValueChange={value => this.handleKnobChange(channel.soundId, variable.name, value)} />
              ))}
            </div>
            {channel.vars.length > 0 ? (
              <SaveButton onClick={() => this.saveParamsTone(channel)}>save</SaveButton>
            ) : null}
          </SoundMixer>
        ))}
        {channels.length === 0 ? (
          <EmptyMixer>No active unmuted sounds</EmptyMixer>
        ) : null}
        <Clear />
      </Table>
    );
  }
}

//
// CSS
//

const Table = styled.div`

`;

const Clear = styled.div`
  clear: both;
`;

const SoundName = styled.div`
  padding: 10px;
  background: #dfdfdf;
  text-align: center;
`;

const SoundMixer = styled.div`
  background: #f3f3f3;
  max-width: 50%;
  margin: 5px;
  float: left;
`;

const SaveButton = styled.div`
  padding: 6px 10px;
  text-align: center;
  cursor: pointer;
  border-top: 1px solid #ccc;
  &:hover {
    background: #e0e0e0;
  }
`;

const EmptyMixer = styled.div`
  padding: 20px;
  color: #777;
  font-family: monospace;
`;
