import React from 'react';
import RAudioNode from './../base/audio-node.js';

export default class RMediaElementSource extends RAudioNode {
  constructor(props) {
    super(props);

    this.params = {};

    this.createNode = this.createNode.bind(this);
  }

  createNode() {
    // a media element can only have a single source node,
    // so silence and discard the previous node before creating a new one
    if (this.node) {
      try { this.node.disconnect(); } catch (e) { /* node not connected */ }
    }

    this.node = this.context.audio.createMediaElementSource(this.props.element);
    this.context.nodes.set(this.props.identifier, this.node);
  }

  componentWillMount() {
    super.componentWillMount();

    if (!this.node) {
      this.createNode();
    }

    this.updateParams = this.updateParams.bind(this);
    this.updateParams(this.props);
  }

  componentWillReceiveProps(nextProps) {
    super.componentWillReceiveProps(nextProps);

    if (nextProps.element !== this.props.element) {
      this.createNode();
      // the fresh node needs to be hooked up to the current destinations
      this.connectToAllDestinations(nextProps.destination, this.node);
    }
  }
}
