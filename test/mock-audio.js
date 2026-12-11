'use strict';

/**
 * A minimal mock of the Web Audio API, sufficient to exercise
 * r-audio's component lifecycle outside of a browser.
 *
 * It tracks every created node so tests can count "live" sources
 * (started and not stopped) and inspect the connection graph.
 */

class MockAudioParam {
  constructor(value) {
    this.value = value;
  }
  setValueAtTime(value) { this.value = value; }
  linearRampToValueAtTime(value) { this.value = value; }
  exponentialRampToValueAtTime(value) { this.value = value; }
}

class MockAudioNode {
  constructor(context, type) {
    this.context = context;
    this.kind = type;
    this.id = ++MockAudioNode.nextId;
    this.connections = new Set();
    this._listeners = {};
    context._allNodes.push(this);
  }

  connect(target) {
    if (!target) throw new Error('TypeError: invalid connect target');
    this.connections.add(target);
  }

  disconnect(...args) {
    if (args.length === 0) {
      this.connections.clear();
      return;
    }
    const target = args[0];
    if (!this.connections.has(target)) {
      throw new Error('NotFoundError: cannot disconnect a node that is not connected');
    }
    this.connections.delete(target);
  }

  addEventListener(name, fn) {
    if (!this._listeners[name]) this._listeners[name] = new Set();
    this._listeners[name].add(fn);
  }

  removeEventListener(name, fn) {
    if (this._listeners[name]) this._listeners[name].delete(fn);
  }

  listenerCount(name) {
    return this._listeners[name] ? this._listeners[name].size : 0;
  }

  _emit(name, event) {
    const listeners = this._listeners[name];
    if (listeners) listeners.forEach(fn => fn(event));
  }
}
MockAudioNode.nextId = 0;

class MockScheduledSourceNode extends MockAudioNode {
  constructor(context, type) {
    super(context, type);
    this.started = false;
    this.stopped = false;
    this.startedAt = null;
    this.stopAt = null;
  }

  start(when = 0) {
    if (this.started) throw new Error('InvalidStateError: start() called twice');
    if (this.stopped) throw new Error('InvalidStateError: cannot start after stop');
    this.started = true;
    this.startedAt = when;
  }

  stop(when = 0) {
    if (this.stopped) return;
    this.stopped = true;
    this.stopAt = when;
    if (this.started) {
      // `ended` always fires asynchronously
      Promise.resolve().then(() => this._emit('ended', { target: this }));
    }
  }
}

class MockAudioContext {
  constructor() {
    this.currentTime = 0;
    this._allNodes = [];
    this.destination = new MockAudioNode(this, 'destination');
    this.state = 'running';
  }

  resume() { this.state = 'running'; return Promise.resolve(); }
  suspend() { this.state = 'suspended'; return Promise.resolve(); }

  createGain() {
    const node = new MockAudioNode(this, 'gain');
    node.gain = new MockAudioParam(1);
    return node;
  }

  createBiquadFilter() {
    const node = new MockAudioNode(this, 'biquad-filter');
    node.frequency = new MockAudioParam(350);
    node.detune = new MockAudioParam(0);
    node.Q = new MockAudioParam(1);
    node.gain = new MockAudioParam(0);
    node.type = 'lowpass';
    return node;
  }

  createStereoPanner() {
    const node = new MockAudioNode(this, 'stereo-panner');
    node.pan = new MockAudioParam(0);
    return node;
  }

  createOscillator() {
    const node = new MockScheduledSourceNode(this, 'oscillator');
    node.frequency = new MockAudioParam(440);
    node.detune = new MockAudioParam(0);
    node.type = 'sine';
    node.setPeriodicWave = wave => { node.periodicWave = wave; };
    return node;
  }

  createBufferSource() {
    const node = new MockScheduledSourceNode(this, 'buffer-source');
    node.buffer = null;
    node.detune = new MockAudioParam(0);
    node.loop = false;
    node.loopStart = 0;
    node.loopEnd = 0;
    node.playbackRate = new MockAudioParam(1);
    return node;
  }

  createConstantSource() {
    const node = new MockScheduledSourceNode(this, 'constant-source');
    node.offset = new MockAudioParam(1);
    return node;
  }

  createMediaElementSource(element) {
    const node = new MockAudioNode(this, 'media-element-source');
    node.mediaElement = element;
    return node;
  }

  createMediaStreamSource(stream) {
    const node = new MockAudioNode(this, 'media-stream-source');
    node.stream = stream;
    return node;
  }

  // test helpers
  liveSources() {
    return this._allNodes.filter(n => n instanceof MockScheduledSourceNode && n.started && !n.stopped);
  }

  sources() {
    return this._allNodes.filter(n => n instanceof MockScheduledSourceNode);
  }
}

module.exports = { MockAudioContext, MockAudioNode, MockScheduledSourceNode, MockAudioParam };
