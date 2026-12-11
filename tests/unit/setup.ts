/**
 * Vitest global setup. jsdom does not implement the Web Audio API, yet several
 * engine modules probe for AudioContext / AudioNode constructors at import time
 * (e.g. webaudio-helper's standards check and module-router's instanceof usage).
 * Install lightweight placeholder globals up front so those modules initialize
 * deterministically; individual specs build their own detailed mock contexts.
 */
class StubAudioParam {
    value = 0;
    cancelScheduledValues() {}
    setValueAtTime() {}
    linearRampToValueAtTime() {}
    exponentialRampToValueAtTime() {}
}

class StubAudioNode {
    connect() {}
    disconnect() {}
}

class StubGainNode extends StubAudioNode {
    gain = new StubAudioParam();
}

class StubOscillatorNode extends StubAudioNode {
    frequency = new StubAudioParam();
    detune = new StubAudioParam();
    start() {}
    stop() {}
}

class StubAudioBufferSourceNode extends StubAudioNode {
    playbackRate = new StubAudioParam();
    start() {}
    stop() {}
}

class StubStereoPannerNode extends StubAudioNode {
    pan = new StubAudioParam();
}

class StubBiquadFilterNode extends StubAudioNode {
    frequency = new StubAudioParam();
    Q = new StubAudioParam();
    gain = new StubAudioParam();
}

const g = globalThis as unknown as Record<string, unknown>;

g.AudioContext = function AudioContext() {};
g.GainNode = StubGainNode;
g.OscillatorNode = StubOscillatorNode;
g.AudioBufferSourceNode = StubAudioBufferSourceNode;
g.StereoPannerNode = StubStereoPannerNode;
g.BiquadFilterNode = StubBiquadFilterNode;
