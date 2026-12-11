import React from 'react';
import RAudioNode from './audio-node.js';

/**
 * Any RAudioNode that can be scheduled to start/end is a RScheduledSource
 *
 * @class      RScheduledSource (name)
 */
export default class RScheduledSource extends RAudioNode {
  constructor(props) {
    super(props);
    this.readyToPlay = false;
    this.playbackScheduled = false;

    this.onEnded = this.onEnded.bind(this);
    this.schedule = this.schedule.bind(this);
    this.reinstantiateNode = this.reinstantiateNode.bind(this);
  }

  onEnded() {
    this.playbackScheduled = false;
    // Web Audio source nodes are one-shot:
    // once ended they can never be restarted, so reinstantiate the node
    // and hook the fresh node up to the current destinations
    this.node = null;
    this.instantiateNode();
    this.connectToAllDestinations(this.props.destination, this.node);
  }

  /**
   * Replaces the current node with a fresh one.
   * The old node is stopped and disconnected, and its `ended` listener is
   * removed first, so that it can neither keep sounding in the background
   * nor resurrect itself (or the new node) through a late `ended` event.
   */
  reinstantiateNode() {
    const oldNode = this.node;

    if (oldNode) {
      oldNode.removeEventListener('ended', this.onEnded);

      if (this.playbackScheduled) {
        // stop() throws if the node was never started, hence the playbackScheduled check
        // and it may still throw if the node already ended on its own, hence the try/catch
        try { oldNode.stop(); } catch (e) { /* node already stopped */ }
      }

      try { oldNode.disconnect(); } catch (e) { /* node not connected */ }
    }

    this.node = null;
    this.playbackScheduled = false;

    this.instantiateNode();
    this.connectToAllDestinations(this.props.destination, this.node);
  }

  schedule() {
    const shouldScheduleStart =
      typeof this.props.start === 'number' &&
      this.readyToPlay &&
      (typeof this.props.stop !== 'number' || this.props.start < this.props.stop);

    const shouldScheduleStop = typeof this.props.stop === 'number';

    if (shouldScheduleStart) {
      if (this.playbackScheduled) {
        // the current node has already been started, and source nodes are one-shot,
        // so replace it with a fresh node in order to apply the current settings
        this.reinstantiateNode();
      }

      try {
        this.node.start(this.props.start || 0, this.props.offset || 0, this.props.duration);
        this.playbackScheduled = true;
      } catch (e) {
        console.warn('Could not start scheduled source', this.node, e); // eslint-disable-line no-console
      }
    } else if (this.playbackScheduled) {
      // the source is currently playing, but the current props
      // no longer describe a playable source - stop it
      this.reinstantiateNode();
    }

    if (shouldScheduleStop && this.playbackScheduled) {
      try {
        this.node.stop(this.props.stop);
      } catch (e) {
        console.warn('Could not schedule stop on scheduled source', this.node, e); // eslint-disable-line no-console
      }
    }
  }
  /**
  Overriding this method enables sources to specify special conditions when playback should be rescheduled.
  e.g. BufferSource should be rescheduled if a new buffer is provided
  **/
  shouldStartWithPropsChange() {
    return false;
  }

  componentDidMount() {
    super.componentDidMount();
    this.schedule();
  }

  componentDidUpdate(prevProps, prevState) {
    super.componentDidUpdate(prevProps, prevState);

    if (prevProps.start !== this.props.start ||
        prevProps.stop !== this.props.stop ||
        this.shouldStartWithPropsChange(prevProps, this.props)) {
      this.schedule();
    }
  }

  componentWillUnmount() {
    // stop playback and detach the `ended` listener,
    // so that a removed source neither keeps sounding
    // nor recreates/reconnects its node after unmounting
    if (this.node) {
      this.node.removeEventListener('ended', this.onEnded);

      if (this.playbackScheduled) {
        try { this.node.stop(); } catch (e) { /* node already stopped */ }
      }

      this.playbackScheduled = false;
    }

    super.componentWillUnmount();
  }
}
