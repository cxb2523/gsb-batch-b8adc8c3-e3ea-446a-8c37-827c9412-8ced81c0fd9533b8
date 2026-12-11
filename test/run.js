'use strict';

/**
 * Lifecycle regression tests for r-audio, run against a mock Web Audio API.
 *
 * Verifies that a declaratively-built audio graph stays consistent with the
 * current declaration across structural changes:
 *  - sources restart with current settings after param/structure changes
 *  - temporarily disconnected nodes reconnect when restored
 *  - removed nodes stop sounding and release their connections
 *  - repeated mutations don't accumulate live sources or registry entries
 *  - no uncaught exceptions during rapid switching
 */

// babel hook must be installed before requiring the (JSX/ESM) library sources
require('babel-register')({ presets: ['env', 'react'], babelrc: false });

const { MockAudioContext, MockAudioParam } = require('./mock-audio.js');

// the library reads window.AudioContext / AudioParam at module load time;
// React's scheduler also expects a window-ish global, so alias globalThis
global.window = globalThis;
window.AudioContext = MockAudioContext;
global.AudioContext = MockAudioContext;
global.AudioParam = MockAudioParam;
window.requestAnimationFrame = window.requestAnimationFrame || (fn => setTimeout(fn, 16));
window.cancelAnimationFrame = window.cancelAnimationFrame || (id => clearTimeout(id));

const React = require('react');
const TestRenderer = require('react-test-renderer');
const {
  RAudioContext,
  RPipeline,
  RSplit,
  RGain,
  RBiquadFilter,
  ROscillator,
  RBufferSource,
  RMediaElementSource
} = require('../index.js');

const h = React.createElement;

let failures = 0;

function assert(condition, message) {
  if (condition) {
    console.log(`  ok - ${message}`);
  } else {
    failures++;
    console.error(`  FAIL - ${message}`);
  }
}

const flush = () => new Promise(resolve => setTimeout(resolve, 0));

// collect uncaught exceptions / unhandled rejections during the run
const uncaught = [];
process.on('unhandledRejection', err => uncaught.push(err));

// RAudioContext stores its node registry on the component instance;
// grab it via a ref for leak assertions
function createGraph(element) {
  let registry = null;
  let audioContext = null;

  const onInit = ctx => { audioContext = ctx; };

  class Probe extends React.Component {
    constructor(props) {
      super(props);
      registry = null;
    }
    render() { return null; }
  }

  const renderer = TestRenderer.create(
    h(RAudioContext, { onInit }, element)
  );

  // the RAudioContext instance is the root; reach its `nodes` map
  const root = renderer.root;
  const audioContextInstance = root.findByType(RAudioContext);
  registry = audioContextInstance.instance.nodes;

  return { renderer, registry, getAudioContext: () => audioContext };
}

async function testBasicWiringAndMutation() {
  console.log('\n# basic wiring and structural mutation');

  const { renderer, registry, getAudioContext } = createGraph(
    h(RPipeline, null,
      h(ROscillator, { start: 0, frequency: 440 }),
      h(RGain, { gain: 0.5 })
    )
  );
  const ctx = getAudioContext();

  let osc = ctx.sources()[0];
  const gain = ctx._allNodes.find(n => n.kind === 'gain');

  assert(osc && osc.started, 'oscillator starts on mount');
  assert(osc.connections.has(gain), 'oscillator connected to gain');
  assert(gain.connections.has(ctx.destination), 'gain connected to destination');
  assert(ctx.liveSources().length === 1, 'exactly one live source');

  // structural mutation: swap the gain for a biquad filter
  renderer.update(
    h(RAudioContext, null,
      h(RPipeline, null,
        h(ROscillator, { start: 0, frequency: 440 }),
        h(RBiquadFilter, { frequency: 600 })
      )
    )
  );
  await flush();

  const filter = ctx._allNodes.find(n => n.kind === 'biquad-filter');
  osc = ctx.sources()[0];
  assert(osc.started && !osc.stopped, 'oscillator keeps playing after mutation');
  assert(osc.connections.has(filter), 'oscillator reconnected to the new filter');
  assert(filter.connections.has(ctx.destination), 'filter connected to destination');
  assert(gain.connections.size === 0, 'removed gain holds no connections');
  assert(ctx.liveSources().length === 1, 'still exactly one live source');

  renderer.unmount();
  assert(registry.size === 0, 'node registry is empty after unmount');
}

async function testDisconnectedToggle() {
  console.log('\n# disconnected prop toggle');

  const { renderer, getAudioContext } = createGraph(
    h(RPipeline, null,
      h(ROscillator, { start: 0, frequency: 440 }),
      h(RGain, { gain: 0.5 })
    )
  );
  const ctx = getAudioContext();
  const osc = ctx.sources()[0];
  const gain = ctx._allNodes.find(n => n.kind === 'gain');

  // temporarily disconnect the oscillator
  renderer.update(
    h(RAudioContext, null,
      h(RPipeline, null,
        h(ROscillator, { start: 0, frequency: 440, disconnected: true }),
        h(RGain, { gain: 0.5 })
      )
    )
  );
  await flush();
  assert(osc.connections.size === 0, 'node is disconnected while `disconnected` is set');

  // restore the connection
  renderer.update(
    h(RAudioContext, null,
      h(RPipeline, null,
        h(ROscillator, { start: 0, frequency: 440 }),
        h(RGain, { gain: 0.5 })
      )
    )
  );
  await flush();
  assert(osc.connections.has(gain), 'node reconnects when `disconnected` is removed');
  assert(ctx.liveSources().length === 1, 'source still live after reconnect');

  renderer.unmount();
}

async function testSourceRestartOnParamChange() {
  console.log('\n# scheduled source restarts with current settings');

  const { renderer, getAudioContext } = createGraph(
    h(RPipeline, null,
      h(ROscillator, { start: 0, frequency: 440 }),
      h(RGain, { gain: 0.5 })
    )
  );
  const ctx = getAudioContext();
  const oldOsc = ctx.sources()[0];
  const gain = ctx._allNodes.find(n => n.kind === 'gain');

  // change the start time: the one-shot node must be replaced and restarted
  renderer.update(
    h(RAudioContext, null,
      h(RPipeline, null,
        h(ROscillator, { start: 2, frequency: 440 }),
        h(RGain, { gain: 0.5 })
      )
    )
  );
  await flush();

  const sources = ctx.sources();
  assert(sources.length === 2, 'a fresh oscillator node was created');
  const newOsc = sources[1];
  assert(oldOsc.stopped, 'old oscillator was stopped');
  assert(oldOsc.connections.size === 0, 'old oscillator holds no connections');
  assert(oldOsc.listenerCount('ended') === 0, 'old oscillator has no lingering ended listeners');
  assert(newOsc.started && newOsc.startedAt === 2, 'new oscillator started with the new start time');
  assert(newOsc.connections.has(gain), 'new oscillator connected to the graph');
  assert(ctx.liveSources().length === 1, 'exactly one live source after restart');

  await flush();
  assert(ctx.liveSources().length === 1, 'stopping the old node did not resurrect anything');

  renderer.unmount();
}

async function testBufferSourceLifecycle() {
  console.log('\n# buffer source end-of-playback and buffer swap');

  const bufferA = { id: 'A' };
  const bufferB = { id: 'B' };

  const { renderer, getAudioContext } = createGraph(
    h(RPipeline, null,
      h(RBufferSource, { buffer: bufferA, start: 0 }),
      h(RGain, { gain: 0.5 })
    )
  );
  const ctx = getAudioContext();

  let source = ctx.sources()[0];
  assert(source.started && source.buffer === bufferA, 'buffer source starts with buffer A');

  // schedule a stop; playback ends -> node must be recreated so it can play again
  renderer.update(
    h(RAudioContext, null,
      h(RPipeline, null,
        h(RBufferSource, { buffer: bufferA, start: 0, stop: 0.5 }),
        h(RGain, { gain: 0.5 })
      )
    )
  );
  await flush();
  await flush();

  assert(ctx.liveSources().length === 0, 'no live sources after playback ended');
  const afterEnd = ctx.sources()[ctx.sources().length - 1];
  assert(!afterEnd.started && !afterEnd.stopped, 'a fresh, unstarted node replaced the ended one');

  // swapping the buffer must restart playback with the new buffer
  renderer.update(
    h(RAudioContext, null,
      h(RPipeline, null,
        h(RBufferSource, { buffer: bufferB, start: 0 }),
        h(RGain, { gain: 0.5 })
      )
    )
  );
  await flush();

  source = ctx.sources()[ctx.sources().length - 1];
  assert(source.started && source.buffer === bufferB, 'buffer source restarted with buffer B');
  assert(ctx.liveSources().length === 1, 'exactly one live source after buffer swap');

  renderer.unmount();
}

async function testRemovedNodeStopsSounding() {
  console.log('\n# removed nodes stop sounding');

  const { renderer, registry, getAudioContext } = createGraph(
    h(RPipeline, null,
      h(ROscillator, { start: 0, frequency: 440 }),
      h(RGain, { gain: 0.5 })
    )
  );
  const ctx = getAudioContext();
  const osc = ctx.sources()[0];
  const gain = ctx._allNodes.find(n => n.kind === 'gain');

  // remove the oscillator from the declaration
  renderer.update(
    h(RAudioContext, null,
      h(RPipeline, null,
        h(RGain, { gain: 0.5 })
      )
    )
  );
  await flush();
  await flush();

  assert(osc.stopped, 'removed oscillator was stopped');
  assert(osc.connections.size === 0, 'removed oscillator holds no connections');
  assert(osc.listenerCount('ended') === 0, 'removed oscillator has no lingering ended listeners');
  assert(ctx.liveSources().length === 0, 'no live sources remain');
  // React reconciles by position, so the remaining gain is a fresh node;
  // the old one must be fully disconnected
  assert(gain.connections.size === 0, 'replaced gain holds no connections');
  const currentGain = ctx._allNodes.filter(n => n.kind === 'gain').pop();
  assert(currentGain.connections.has(ctx.destination), 'remaining gain still connected to destination');
  assert(registry.size === 1, 'registry only tracks the remaining node');

  renderer.unmount();
}

async function testRapidMutationStress() {
  console.log('\n# rapid structural switching (50 iterations)');

  const { renderer, registry, getAudioContext } = createGraph(
    h(RPipeline, null,
      h(ROscillator, { start: 0, frequency: 440 }),
      h(RGain, { gain: 0.5 })
    )
  );
  const ctx = getAudioContext();

  for (let i = 0; i < 50; i++) {
    const useFilter = i % 2 === 0;
    const middle = useFilter
      ? h(RBiquadFilter, { frequency: 400 + i })
      : h(RGain, { gain: 0.4 });

    renderer.update(
      h(RAudioContext, null,
        h(RPipeline, null,
          h(ROscillator, { start: i % 3, frequency: 220 + i }),
          middle
        )
      )
    );
  }
  await flush();
  await flush();

  assert(ctx.liveSources().length === 1, `exactly one live source after 50 mutations (got ${ctx.liveSources().length})`);

  const live = ctx.liveSources()[0];
  const middleNode = ctx._allNodes.filter(n => n.kind === 'gain' || n.kind === 'biquad-filter').pop();
  assert(live.connections.has(middleNode), 'the live source is connected to the current middle node');
  assert(middleNode.connections.has(ctx.destination), 'current middle node connected to destination');

  const staleLive = ctx.sources().filter(s => s !== live && s.started && !s.stopped);
  assert(staleLive.length === 0, 'no stale sources from earlier versions still running');
  assert(registry.size === 2, `node registry did not grow (size ${registry.size})`);

  renderer.unmount();
  await flush();
  assert(ctx.liveSources().length === 0, 'no live sources after unmount');
  assert(registry.size === 0, 'registry empty after unmount');
}

async function testSplitMutation() {
  console.log('\n# split graph mutation');

  const { renderer, registry, getAudioContext } = createGraph(
    h(RPipeline, null,
      h(ROscillator, { start: 0, frequency: 440 }),
      h(RSplit, null,
        h(RGain, { gain: 0.5 }),
        h(RGain, { gain: 0.25 })
      )
    )
  );
  const ctx = getAudioContext();
  const osc = ctx.sources()[0];
  const gains = ctx._allNodes.filter(n => n.kind === 'gain');

  assert(gains.every(g => osc.connections.has(g)), 'oscillator connected to both split branches');

  // remove the split entirely
  renderer.update(
    h(RAudioContext, null,
      h(RPipeline, null,
        h(ROscillator, { start: 0, frequency: 440 })
      )
    )
  );
  await flush();
  await flush();

  const currentOsc = ctx.liveSources()[0];
  assert(currentOsc && currentOsc.connections.has(ctx.destination), 'source connected straight to destination after split removal');
  assert(gains.every(g => g.connections.size === 0), 'removed branch nodes hold no connections');
  assert(ctx.liveSources().length === 1, 'exactly one live source');

  renderer.unmount();
  assert(registry.size === 0, 'registry empty after unmount');
}

async function testMediaElementSwap() {
  console.log('\n# media element source swap');

  const elementA = { id: 'elementA' };
  const elementB = { id: 'elementB' };

  const { renderer, getAudioContext } = createGraph(
    h(RPipeline, null,
      h(RMediaElementSource, { element: elementA }),
      h(RGain, { gain: 0.5 })
    )
  );
  const ctx = getAudioContext();
  const gain = ctx._allNodes.find(n => n.kind === 'gain');
  const nodeA = ctx._allNodes.find(n => n.kind === 'media-element-source');

  assert(nodeA.connections.has(gain), 'media element source connected on mount');

  renderer.update(
    h(RAudioContext, null,
      h(RPipeline, null,
        h(RMediaElementSource, { element: elementB }),
        h(RGain, { gain: 0.5 })
      )
    )
  );
  await flush();

  const mediaNodes = ctx._allNodes.filter(n => n.kind === 'media-element-source');
  assert(mediaNodes.length === 2, 'a new source node was created for the new element');
  assert(nodeA.connections.size === 0, 'old element node no longer connected (no residual sound)');
  assert(mediaNodes[1].connections.has(gain), 'new element node connected to the graph');

  renderer.unmount();
}

async function main() {
  const tests = [
    testBasicWiringAndMutation,
    testDisconnectedToggle,
    testSourceRestartOnParamChange,
    testBufferSourceLifecycle,
    testRemovedNodeStopsSounding,
    testRapidMutationStress,
    testSplitMutation,
    testMediaElementSwap
  ];

  for (const test of tests) {
    try {
      await test();
    } catch (e) {
      failures++;
      console.error(`  FAIL - ${test.name} threw: ${e.stack}`);
    }
  }

  await flush();

  assert(uncaught.length === 0, `no unhandled rejections during the run (got ${uncaught.length})`);
  if (uncaught.length) console.error(uncaught);

  console.log(failures === 0 ? '\nAll tests passed.' : `\n${failures} assertion(s) FAILED.`);
  process.exit(failures === 0 ? 0 : 1);
}

main();
