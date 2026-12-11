/**
 * Lightweight, deterministic mock of the Web Audio API used to exercise the
 * AudioService voice lifecycle (pooling, retrigger, stop/reset and automation
 * targeting) without requiring a real AudioContext (unavailable in jsdom).
 *
 * The mocks only implement the surface area touched by the engine and keep
 * references to all created source nodes so tests can simulate their
 * asynchronous "onended" callbacks in a controlled fashion.
 */
import { vi } from "vitest";

export type MockAudioParam = {
    value: number,
    cancelScheduledValues: ReturnType<typeof vi.fn>,
    setValueAtTime: ReturnType<typeof vi.fn>,
    linearRampToValueAtTime: ReturnType<typeof vi.fn>,
    exponentialRampToValueAtTime: ReturnType<typeof vi.fn>,
};

const createAudioParam = ( value = 0 ): MockAudioParam => ({
    value,
    cancelScheduledValues: vi.fn(),
    setValueAtTime: vi.fn(),
    linearRampToValueAtTime: vi.fn(),
    exponentialRampToValueAtTime: vi.fn(),
});

export class MockAudioNode {
    public connect: ReturnType<typeof vi.fn> = vi.fn();
    public disconnect: ReturnType<typeof vi.fn> = vi.fn();
}

export class MockGainNode extends MockAudioNode {
    public gain: MockAudioParam = createAudioParam( 1 );
}

export class MockStereoPannerNode extends MockAudioNode {
    public pan: MockAudioParam = createAudioParam( 0 );
}

export class MockBiquadFilterNode extends MockAudioNode {
    public type: BiquadFilterType = "lowpass";
    public frequency: MockAudioParam = createAudioParam( 440 );
    public Q: MockAudioParam = createAudioParam( 1 );
    public gain: MockAudioParam = createAudioParam( 0 );
}

export class MockWaveShaperNode extends MockAudioNode {
    public curve: Float32Array | null = null;
}

export class MockDelayNode extends MockAudioNode {
    public delayTime: MockAudioParam = createAudioParam( 0 );
}

export class MockAnalyserNode extends MockAudioNode {
    public getByteFrequencyData: ReturnType<typeof vi.fn> = vi.fn();
}

export class MockDynamicsCompressorNode extends MockAudioNode {
    public threshold: MockAudioParam = createAudioParam( -24 );
    public knee: MockAudioParam = createAudioParam( 30 );
    public ratio: MockAudioParam = createAudioParam( 12 );
    public attack: MockAudioParam = createAudioParam( 0.003 );
    public release: MockAudioParam = createAudioParam( 0.25 );
}

export class MockChannelMergerNode extends MockAudioNode {}
export class MockChannelSplitterNode extends MockAudioNode {}

export class MockPeriodicWave {}

type StopRecord = { time: number | undefined };

export class MockAudioScheduledSourceNode extends MockAudioNode {
    public onended: (() => void) | null = null;
    public stopCalls: StopRecord[] = [];
    public started = false;
    /** whether the source has reached its end state (onended has been dispatched) */
    public ended = false;
    public start( _time?: number ): void {
        this.started = true;
    }
    public stop( time?: number ): void {
        this.stopCalls.push({ time });
    }
    /**
     * simulate the browser firing the ended event (e.g. after a scheduled stop
     * or a finite buffer finishing playback). A real AudioScheduledSourceNode is
     * terminal once ended and retains no onended handler afterwards.
     */
    public fireEnded(): void {
        this.ended = true;
        const handler = this.onended;
        this.onended = null;
        handler?.();
    }
    /**
     * model the asynchronous delivery of the ended event, as a real Web Audio
     * implementation invokes onended on a subsequent task (allowing release tails
     * to resolve after newer notes have already been triggered). The node only
     * reaches its terminal state once the queued task runs.
     */
    public fireEndedAsync(): Promise<void> {
        const handler = this.onended;
        this.onended = null;
        return new Promise( resolve => {
            queueMicrotask(() => {
                this.ended = true;
                handler?.();
                resolve();
            });
        });
    }
}

export class MockOscillatorNode extends MockAudioScheduledSourceNode {
    public type = "sine";
    public frequency: MockAudioParam = createAudioParam( 440 );
    public detune: MockAudioParam = createAudioParam( 0 );
    public setPeriodicWave: ReturnType<typeof vi.fn> = vi.fn();
    /**
     * marked by the spec helper when the AudioService attaches an onended voice
     * lifecycle handler, distinguishing voice generators from persistent filter
     * LFO oscillators. Remains set after the node reaches its terminal state.
     */
    public isVoiceGenerator = false;
}

export class MockAudioBufferSourceNode extends MockAudioScheduledSourceNode {
    public buffer: AudioBuffer | null = null;
    public loop = false;
    public playbackRate: MockAudioParam = createAudioParam( 1 );
}

export class MockAudioBuffer {
    public sampleRate: number;
    public length: number;
    public duration: number;
    public numberOfChannels: number;
    private data: Float32Array;
    constructor( numberOfChannels: number, length: number, sampleRate: number ) {
        this.numberOfChannels = numberOfChannels;
        this.length = length;
        this.sampleRate = sampleRate;
        this.duration = length / sampleRate;
        this.data = new Float32Array( length );
    }
    getChannelData( _channel?: number ): Float32Array {
        return this.data;
    }
}

export type MockAudioContext = {
    sampleRate: number,
    currentTime: number,
    destination: MockAudioNode,
    oscillators: MockOscillatorNode[],
    bufferSources: MockAudioBufferSourceNode[],
    createGain: () => MockGainNode,
    createStereoPanner: () => MockStereoPannerNode,
    createBiquadFilter: () => MockBiquadFilterNode,
    createWaveShaper: () => MockWaveShaperNode,
    createDelay: () => MockDelayNode,
    createAnalyser: () => MockAnalyserNode,
    createDynamicsCompressor: () => MockDynamicsCompressorNode,
    createChannelMerger: () => MockChannelMergerNode,
    createChannelSplitter: () => MockChannelSplitterNode,
    createOscillator: () => MockOscillatorNode,
    createBufferSource: () => MockAudioBufferSourceNode,
    createBuffer: ( channels: number, length: number, sampleRate: number ) => MockAudioBuffer,
    createPeriodicWave: () => MockPeriodicWave,
    /** fire the onended handler of every source node created so far */
    flushEnded: () => void,
};

export const createMockAudioContext = (): MockAudioContext => {
    const oscillators: MockOscillatorNode[] = [];
    const bufferSources: MockAudioBufferSourceNode[] = [];
    return {
        sampleRate: 44100,
        currentTime: 1000,
        destination: new MockAudioNode(),
        oscillators,
        bufferSources,
        createGain: () => new MockGainNode(),
        createStereoPanner: () => new MockStereoPannerNode(),
        createBiquadFilter: () => new MockBiquadFilterNode(),
        createWaveShaper: () => new MockWaveShaperNode(),
        createDelay: () => new MockDelayNode(),
        createAnalyser: () => new MockAnalyserNode(),
        createDynamicsCompressor: () => new MockDynamicsCompressorNode(),
        createChannelMerger: () => new MockChannelMergerNode(),
        createChannelSplitter: () => new MockChannelSplitterNode(),
        createOscillator: () => {
            const node = new MockOscillatorNode();
            oscillators.push( node );
            return node;
        },
        createBufferSource: () => {
            const node = new MockAudioBufferSourceNode();
            bufferSources.push( node );
            return node;
        },
        createBuffer: ( channels, length, sampleRate ) => new MockAudioBuffer( channels, length, sampleRate ),
        createPeriodicWave: () => new MockPeriodicWave(),
        flushEnded: () => {
            [ ...oscillators, ...bufferSources ].forEach( node => node.fireEnded());
        },
    };
};

/**
 * install the minimal global constructors the engine probes for at module
 * import time (webaudio-helper "isStandards" check and module-router's
 * instanceof GainNode checks).
 */
export const installWebAudioGlobals = (): void => {
    const g = globalThis as unknown as Record<string, unknown>;
    g.AudioContext = function AudioContext() {};
    g.GainNode = MockGainNode;
    g.OscillatorNode = MockOscillatorNode;
    g.AudioBufferSourceNode = MockAudioBufferSourceNode;
    g.StereoPannerNode = MockStereoPannerNode;
    g.BiquadFilterNode = MockBiquadFilterNode;
};
