/**
 * Lifecycle tests for the visualization components and the underlying
 * useAudioAnalyser hook.
 *
 * These tests reproduce the reported production problems:
 *  - spectrum freezes on the last frame / goes blank when the input source is
 *    replaced, disconnected or reconnected
 *  - recovered signals don't resume updating (old input's data lingers)
 *  - analysis parameter changes keep drawing with the old settings
 *  - rapid switching accumulates audio nodes / connections
 *
 * The global Web Audio mocks in setup.ts are very permissive but do not model
 * analyser data or connections, so these tests build their own controllable
 * fakes on top of the same AudioProvider wrapper.
 */
import React from 'react';
import { act, render } from '@testing-library/react';
import { AudioProvider, useAudioContext } from '../context/AudioContext';
import { SpectrumAnalyzer } from '../components/visualizations/SpectrumAnalyzer';
import { Oscilloscope } from '../components/visualizations/Oscilloscope';
import { LevelMeter } from '../components/visualizations/LevelMeter';
import type { ModStream, ModStreamRef } from '../types/ModStream';

/** Captures the provider's live AudioContext into a holder the test can read. */
const ContextProbe: React.FC<{ holder: { ctx: AudioContext | null } }> = ({ holder }) => {
  holder.ctx = useAudioContext();
  return null;
};

interface FakeAnalyser {
  node: AnalyserNode;
  fftSize: number;
  frequencyBinCount: number;
  minDecibels: number;
  maxDecibels: number;
  smoothingTimeConstant: number;
  /** Controls what getByte*Data writes into the caller's buffer. */
  mode: 'silence-frequency' | 'signal-frequency' | 'silence-time' | 'signal-time';
  signalValue: number;
  getByteFrequencyData: jest.Mock;
  getByteTimeDomainData: jest.Mock;
  connect: jest.Mock;
  disconnect: jest.Mock;
}

interface FakeAudioNode {
  node: AudioNode;
  connect: jest.Mock;
  disconnect: jest.Mock;
}

let analysers: FakeAnalyser[] = [];
let inputNodes: FakeAudioNode[] = [];

const createFakeAnalyser = (): FakeAnalyser => {
  const fake: FakeAnalyser = {
    fftSize: 2048,
    get frequencyBinCount() {
      return fake.fftSize / 2;
    },
    minDecibels: -100,
    maxDecibels: -30,
    smoothingTimeConstant: 0.8,
    mode: 'silence-frequency',
    signalValue: 200,
    getByteFrequencyData: jest.fn((array: Uint8Array) => {
      if (fake.mode === 'signal-frequency') {
        for (let i = 0; i < array.length; i++) array[i] = fake.signalValue;
      } else {
        for (let i = 0; i < array.length; i++) array[i] = 0;
      }
    }),
    getByteTimeDomainData: jest.fn((array: Uint8Array) => {
      if (fake.mode === 'signal-time') {
        // Alternating extremes -> strong RMS/peak.
        for (let i = 0; i < array.length; i++) array[i] = i % 2 === 0 ? 0 : 255;
      } else {
        for (let i = 0; i < array.length; i++) array[i] = 128;
      }
    }),
    connect: jest.fn(),
    disconnect: jest.fn(),
  } as unknown as FakeAnalyser;

  // The stand-in AnalyserNode is the object itself (it carries every method
  // the hook calls on the node).
  fake.node = fake as unknown as AnalyserNode;
  analysers.push(fake);
  return fake;
};

const createFakeInputNode = (): FakeAudioNode => {
  const connect = jest.fn();
  const disconnect = jest.fn();
  const fake = { connect, disconnect } as unknown as FakeAudioNode;
  // The stand-in AudioNode is the object carrying the connect/disconnect spies.
  fake.node = fake as unknown as AudioNode;
  inputNodes.push(fake);
  return fake;
};

const makeStream = (fakeNode: FakeAudioNode, ctx: AudioContext): ModStream => ({
  audioNode: fakeNode.node,
  gain: fakeNode.node as unknown as GainNode,
  context: ctx,
  metadata: { label: 'fake', sourceType: 'tone' },
});

/** Flushes pending rAF callbacks a number of times, wrapped in act(). */
const flushFrames = async (frames: number) => {
  for (let i = 0; i < frames; i++) {
    await act(async () => {
      await new Promise<void>(resolve => {
        requestAnimationFrame(() => resolve());
      });
    });
  }
};

const Wrapper: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <AudioProvider>{children}</AudioProvider>
);

describe('Visualization lifecycle', () => {
  let originalCreateAnalyser: typeof AudioContext.prototype.createAnalyser;

  beforeEach(() => {
    analysers = [];
    inputNodes = [];
    originalCreateAnalyser = AudioContext.prototype.createAnalyser;
    AudioContext.prototype.createAnalyser = jest.fn(function (this: AudioContext) {
      const fake = createFakeAnalyser();
      return fake.node;
    });
  });

  afterEach(() => {
    AudioContext.prototype.createAnalyser = originalCreateAnalyser;
    jest.restoreAllMocks();
  });

  describe('SpectrumAnalyzer', () => {
    it('creates an analyser and connects the input node once', async () => {
      const input: ModStreamRef = { current: null };
      const ctxHolder: { ctx: AudioContext | null } = { ctx: null };

      render(
        <Wrapper>
          <ContextProbe holder={ctxHolder} />
          <SpectrumAnalyzer input={input}>
            {() => <div>viz</div>}
          </SpectrumAnalyzer>
        </Wrapper>,
      );

      await flushFrames(2);

      const source = createFakeInputNode();
      act(() => {
        input.current = makeStream(source, ctxHolder.ctx!);
      });
      await flushFrames(2);

      expect(analysers).toHaveLength(1);
      expect(source.connect).toHaveBeenCalledTimes(1);
      expect(source.connect).toHaveBeenCalledWith(analysers[0].node);
    });

    it('updates frames continuously while a signal is present', async () => {
      const input: ModStreamRef = { current: null };
      const ctxHolder: { ctx: AudioContext | null } = { ctx: null };
      const captured: Uint8Array[] = [];

      render(
        <Wrapper>
          <ContextProbe holder={ctxHolder} />
          <SpectrumAnalyzer input={input}>
            {({ dataArray }) => {
              captured.push(dataArray);
              return <div>viz</div>;
            }}
          </SpectrumAnalyzer>
        </Wrapper>,
      );

      const source = createFakeInputNode();
      act(() => {
        input.current = makeStream(source, ctxHolder.ctx!);
      });
      await flushFrames(1);
      analysers[0].mode = 'signal-frequency';
      await flushFrames(3);

      const latest = captured[captured.length - 1];
      expect(latest.length).toBeGreaterThan(0);
      expect(latest[0]).toBe(analysers[0].signalValue);
    });

    it('clears to an empty buffer immediately when the input disconnects', async () => {
      const input: ModStreamRef = { current: null };
      const ctxHolder: { ctx: AudioContext | null } = { ctx: null };
      const states: { active: boolean; len: number }[] = [];

      render(
        <Wrapper>
          <ContextProbe holder={ctxHolder} />
          <SpectrumAnalyzer input={input}>
            {({ isActive, bufferLength }) => {
              states.push({ active: isActive, len: bufferLength });
              return <div>viz</div>;
            }}
          </SpectrumAnalyzer>
        </Wrapper>,
      );

      const source = createFakeInputNode();
      act(() => {
        input.current = makeStream(source, ctxHolder.ctx!);
      });
      await flushFrames(2);
      expect(states[states.length - 1].active).toBe(true);

      // Disconnect: null out the stream like the sources do on teardown.
      act(() => {
        input.current = null;
      });
      await flushFrames(2);

      const finalState = states[states.length - 1];
      expect(finalState.active).toBe(false);
      expect(finalState.len).toBe(0);
    });

    it('tears down the old connection and builds a fresh one on input replacement', async () => {
      const input: ModStreamRef = { current: null };
      const ctxHolder: { ctx: AudioContext | null } = { ctx: null };

      render(
        <Wrapper>
          <ContextProbe holder={ctxHolder} />
          <SpectrumAnalyzer input={input}>
            {() => <div>viz</div>}
          </SpectrumAnalyzer>
        </Wrapper>,
      );

      const sourceA = createFakeInputNode();
      act(() => {
        input.current = makeStream(sourceA, ctxHolder.ctx!);
      });
      await flushFrames(2);
      expect(analysers).toHaveLength(1);

      const sourceB = createFakeInputNode();
      act(() => {
        input.current = makeStream(sourceB, ctxHolder.ctx!);
      });
      await flushFrames(2);

      // A second analyser was created for the new input...
      expect(analysers).toHaveLength(2);
      // ...and the OLD input -> old analyser edge was explicitly removed.
      expect(sourceA.disconnect).toHaveBeenCalledWith(analysers[0].node);
      // The old analyser itself was disconnected too.
      expect(analysers[0].disconnect).toHaveBeenCalled();
      // The new input feeds the new analyser.
      expect(sourceB.connect).toHaveBeenCalledWith(analysers[1].node);
    });

    it('does not accumulate analyser nodes or connections under rapid repeated switching', async () => {
      const input: ModStreamRef = { current: null };
      const ctxHolder: { ctx: AudioContext | null } = { ctx: null };

      render(
        <Wrapper>
          <ContextProbe holder={ctxHolder} />
          <SpectrumAnalyzer input={input}>
            {() => <div>viz</div>}
          </SpectrumAnalyzer>
        </Wrapper>,
      );
      await flushFrames(1);

      // Fast synchronous-style swaps, each followed by a single frame.
      for (let i = 0; i < 6; i++) {
        const source = createFakeInputNode();
        act(() => {
          input.current = makeStream(source, ctxHolder.ctx!);
        });
        await flushFrames(1);
      }
      // End on null (disconnect).
      act(() => {
        input.current = null;
      });
      await flushFrames(2);

      // One analyser per connected input — never duplicates for the same node.
      expect(analysers.length).toBe(6);
      // Every analyser was disconnected when superseded or on final teardown.
      analysers.forEach(a => expect(a.disconnect).toHaveBeenCalled());
      // Every input node's connection was explicitly removed.
      inputNodes.forEach(n => expect(n.disconnect).toHaveBeenCalled());
    });

    it('resumes updating after disconnect -> reconnect and never shows stale data', async () => {
      const input: ModStreamRef = { current: null };
      const ctxHolder: { ctx: AudioContext | null } = { ctx: null };
      const states: { active: boolean; len: number }[] = [];

      render(
        <Wrapper>
          <ContextProbe holder={ctxHolder} />
          <SpectrumAnalyzer input={input}>
            {({ isActive, bufferLength, dataArray }) => {
              states.push({ active: isActive, len: bufferLength });
              return <div data-testid="v">{dataArray.length}</div>;
            }}
          </SpectrumAnalyzer>
        </Wrapper>,
      );

      const sourceA = createFakeInputNode();
      act(() => {
        input.current = makeStream(sourceA, ctxHolder.ctx!);
      });
      await flushFrames(2);

      act(() => {
        input.current = null;
      });
      await flushFrames(2);
      expect(states[states.length - 1].active).toBe(false);

      // Reconnect a different node (same logical source).
      const sourceB = createFakeInputNode();
      act(() => {
        input.current = makeStream(sourceB, ctxHolder.ctx!);
      });
      analysers[analysers.length - 1].mode = 'signal-frequency';
      await flushFrames(3);

      expect(states[states.length - 1].active).toBe(true);
      expect(states[states.length - 1].len).toBeGreaterThan(0);
      expect(sourceB.connect).toHaveBeenCalled();
    });

    it('applies fftSize changes in place without creating a new analyser', async () => {
      const input: ModStreamRef = { current: null };
      const ctxHolder: { ctx: AudioContext | null } = { ctx: null };

      const Harness: React.FC = () => {
        const [fft, setFft] = React.useState(2048);
        React.useEffect(() => {
          (window as any).__setFft = setFft;
        }, []);
        return (
          <SpectrumAnalyzer input={input} fftSize={fft}>
            {({ bufferLength }) => <div data-testid="bins">{bufferLength}</div>}
          </SpectrumAnalyzer>
        );
      };

      const { getByTestId } = render(
        <Wrapper>
          <ContextProbe holder={ctxHolder} />
          <Harness />
        </Wrapper>,
      );

      const source = createFakeInputNode();
      act(() => {
        input.current = makeStream(source, ctxHolder.ctx!);
      });
      await flushFrames(2);
      expect(analysers).toHaveLength(1);
      const analyser = analysers[0];
      expect(analyser.fftSize).toBe(2048);

      act(() => {
        (window as any).__setFft(4096);
      });
      await flushFrames(2);

      // Same analyser node, mutated in place; new bin count exposed immediately.
      expect(analysers).toHaveLength(1);
      expect(analyser.fftSize).toBe(4096);
      expect(getByTestId('bins').textContent).toBe('2048');
    });

    it('applies decibel range and smoothing changes in place', async () => {
      const input: ModStreamRef = { current: null };
      const ctxHolder: { ctx: AudioContext | null } = { ctx: null };

      const Harness: React.FC = () => {
        const [minDb, setMinDb] = React.useState(-90);
        const [maxDb, setMaxDb] = React.useState(-10);
        const [smoothing, setSmoothing] = React.useState(0.8);
        React.useEffect(() => {
          Object.assign(window, {
            __setMinDb: setMinDb,
            __setMaxDb: setMaxDb,
            __setSmoothing: setSmoothing,
          });
        }, []);
        return (
          <SpectrumAnalyzer
            input={input}
            minDecibels={minDb}
            maxDecibels={maxDb}
            smoothingTimeConstant={smoothing}
          >
            {() => <div>viz</div>}
          </SpectrumAnalyzer>
        );
      };

      render(
        <Wrapper>
          <ContextProbe holder={ctxHolder} />
          <Harness />
        </Wrapper>,
      );

      const source = createFakeInputNode();
      act(() => {
        input.current = makeStream(source, ctxHolder.ctx!);
      });
      await flushFrames(2);
      const analyser = analysers[0];

      act(() => {
        (window as any).__setMinDb(-70);
        (window as any).__setMaxDb(-5);
        (window as any).__setSmoothing(0.2);
      });
      await flushFrames(2);

      expect(analyser.minDecibels).toBe(-70);
      expect(analyser.maxDecibels).toBe(-5);
      expect(analyser.smoothingTimeConstant).toBe(0.2);
      // Still the single original analyser — no graph rebuild.
      expect(analysers).toHaveLength(1);
      expect(source.connect).toHaveBeenCalledTimes(1);
    });

    it('keeps a single rAF loop across parameter and input changes', async () => {
      const input: ModStreamRef = { current: null };
      const ctxHolder: { ctx: AudioContext | null } = { ctx: null };
      const rafSpy = jest.spyOn(window, 'requestAnimationFrame');
      const cancelSpy = jest.spyOn(window, 'cancelAnimationFrame');

      const Harness: React.FC = () => {
        const [fft, setFft] = React.useState(2048);
        React.useEffect(() => {
          (window as any).__setFft = setFft;
        }, []);
        return (
          <SpectrumAnalyzer input={input} fftSize={fft}>
            {() => <div>viz</div>}
          </SpectrumAnalyzer>
        );
      };

      render(
        <Wrapper>
          <ContextProbe holder={ctxHolder} />
          <Harness />
        </Wrapper>,
      );
      await flushFrames(2);
      const rafAfterMount = rafSpy.mock.calls.length;

      act(() => {
        (window as any).__setFft(1024);
      });
      await flushFrames(2);

      // Parameter changes must not restart the loop: no extra rAF chain spawned.
      expect(rafSpy.mock.calls.length).toBeGreaterThan(rafAfterMount);
      const framesSinceMount = rafSpy.mock.calls.length - rafAfterMount;
      // Only self-perpetuating frame scheduling, no burst of new chains.
      expect(framesSinceMount).toBeLessThanOrEqual(4);

      const source = createFakeInputNode();
      act(() => {
        input.current = makeStream(source, ctxHolder.ctx!);
      });
      await flushFrames(2);

      // Loop still alive (keeps scheduling) and was never cancelled on updates.
      expect(cancelSpy).not.toHaveBeenCalled();
      rafSpy.mockRestore();
      cancelSpy.mockRestore();
    });

    it('cancels the rAF loop and disconnects everything on unmount', async () => {
      const input: ModStreamRef = { current: null };
      const ctxHolder: { ctx: AudioContext | null } = { ctx: null };
      const cancelSpy = jest.spyOn(window, 'cancelAnimationFrame');

      const { unmount } = render(
        <Wrapper>
          <ContextProbe holder={ctxHolder} />
          <SpectrumAnalyzer input={input}>
            {() => <div>viz</div>}
          </SpectrumAnalyzer>
        </Wrapper>,
      );

      const source = createFakeInputNode();
      act(() => {
        input.current = makeStream(source, ctxHolder.ctx!);
      });
      await flushFrames(2);

      unmount();

      expect(cancelSpy).toHaveBeenCalled();
      expect(analysers[0].disconnect).toHaveBeenCalled();
      expect(source.disconnect).toHaveBeenCalledWith(analysers[0].node);
      cancelSpy.mockRestore();
    });
  });

  describe('same-node rewiring (stable gain node, swapped upstream source)', () => {
    it('resets the analyser when signal returns after sustained silence', async () => {
      const input: ModStreamRef = { current: null };
      const ctxHolder: { ctx: AudioContext | null } = { ctx: null };

      render(
        <Wrapper>
          <ContextProbe holder={ctxHolder} />
          <SpectrumAnalyzer input={input}>
            {() => <div>viz</div>}
          </SpectrumAnalyzer>
        </Wrapper>,
      );

      // A persistent gain-like node whose identity never changes (the
      // Microphone / MP3Deck pattern): the source behind it is swapped.
      const stableNode = createFakeInputNode();
      act(() => {
        input.current = makeStream(stableNode, ctxHolder.ctx!);
      });
      await flushFrames(2);
      expect(analysers).toHaveLength(1);
      const firstAnalyser = analysers[0];

      // Upstream source dies -> silence, but the exposed node stays the same.
      firstAnalyser.mode = 'silence-frequency';
      await flushFrames(35); // exceeds the silence watchdog threshold

      // Upstream source is replaced and signal resumes through the same node.
      firstAnalyser.mode = 'signal-frequency';
      await flushFrames(3);

      // The watchdog rebuilt the analyser to clear the stale smoothing history.
      expect(analysers.length).toBeGreaterThan(1);
      const rebuilt = analysers[analysers.length - 1];
      expect(stableNode.connect).toHaveBeenLastCalledWith(rebuilt.node);
      expect(firstAnalyser.disconnect).toHaveBeenCalled();
    });
  });

  describe('Oscilloscope', () => {
    it('clears on disconnect and reconnects with fresh data', async () => {
      const input: ModStreamRef = { current: null };
      const ctxHolder: { ctx: AudioContext | null } = { ctx: null };
      const states: { active: boolean; len: number }[] = [];

      render(
        <Wrapper>
          <ContextProbe holder={ctxHolder} />
          <Oscilloscope input={input}>
            {({ isActive, bufferLength }) => {
              states.push({ active: isActive, len: bufferLength });
              return <div>scope</div>;
            }}
          </Oscilloscope>
        </Wrapper>,
      );

      const source = createFakeInputNode();
      act(() => {
        input.current = makeStream(source, ctxHolder.ctx!);
      });
      await flushFrames(2);
      expect(states[states.length - 1].active).toBe(true);

      act(() => {
        input.current = null;
      });
      await flushFrames(2);
      expect(states[states.length - 1]).toEqual({ active: false, len: 0 });

      const source2 = createFakeInputNode();
      act(() => {
        input.current = makeStream(source2, ctxHolder.ctx!);
      });
      await flushFrames(2);
      expect(states[states.length - 1].active).toBe(true);
      expect(source2.connect).toHaveBeenCalled();
    });
  });

  describe('LevelMeter', () => {
    it('resets level and peak to zero when the input disconnects', async () => {
      const input: ModStreamRef = { current: null };
      const ctxHolder: { ctx: AudioContext | null } = { ctx: null };
      const readings: { level: number; peak: number; active: boolean }[] = [];

      render(
        <Wrapper>
          <ContextProbe holder={ctxHolder} />
          <LevelMeter input={input} peakHoldTime={5000}>
            {({ level, peak, isActive }) => {
              readings.push({ level, peak, active: isActive });
              return <div>meter</div>;
            }}
          </LevelMeter>
        </Wrapper>,
      );

      const source = createFakeInputNode();
      act(() => {
        input.current = makeStream(source, ctxHolder.ctx!);
      });
      await flushFrames(1);
      analysers[0].mode = 'signal-time';
      await flushFrames(3);

      const activeReading = readings[readings.length - 1];
      expect(activeReading.active).toBe(true);
      expect(activeReading.peak).toBeGreaterThan(0);

      act(() => {
        input.current = null;
      });
      await flushFrames(2);

      const idleReading = readings[readings.length - 1];
      expect(idleReading.active).toBe(false);
      expect(idleReading.level).toBe(0);
      expect(idleReading.peak).toBe(0);
    });
  });
});
