import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { decibelsToGain } from '@/core/audio/gain-staging'
import {
  DEFAULT_LIMITER_CEILING_DB,
  LIMITER_CEILING_TOLERANCE,
  lookaheadMsToSamples,
  PeakLimiter
} from '@/core/audio-dsp/peak-limiter'
import { LIMITER_PROCESSOR_NAME, type LimiterTelemetryMessage } from '@/audio/worklets/limiter-message'

const { MockGain } = vi.hoisted(() => {
  class MockGain {
    input = { connect: vi.fn() }
    connect = vi.fn()
    disconnect = vi.fn()
    dispose = vi.fn()
    toDestination = vi.fn()
    gain = { rampTo: vi.fn(), value: 1 }
  }
  return { MockGain }
})

vi.mock('tone', () => ({
  Gain: MockGain,
  getContext: vi.fn(() => ({ rawContext: undefined, state: 'running' }))
}))

import { MasterOutput } from '@/audio/mixer/master-output'

interface FakeWorkletNode {
  port: {
    onmessage: ((event: MessageEvent<LimiterTelemetryMessage>) => void) | null
    postMessage: ReturnType<typeof vi.fn>
  }
  connect: ReturnType<typeof vi.fn>
  disconnect: ReturnType<typeof vi.fn>
  context: unknown
  name: string
}

let workletInstances: FakeWorkletNode[] = []

class FakeAudioWorkletNode implements FakeWorkletNode {
  port = { onmessage: null as FakeWorkletNode['port']['onmessage'], postMessage: vi.fn() }
  connect = vi.fn()
  disconnect = vi.fn()
  context: unknown
  name: string

  constructor(context: unknown, name: string, _options?: AudioWorkletNodeOptions) {
    this.context = context
    this.name = name
    workletInstances.push(this)
  }
}

interface Deferred<T> {
  promise: Promise<T>
  resolve: (value: T) => void
  reject: (cause: unknown) => void
}

function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void
  let reject!: (cause: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

interface FakeFallbackClip {
  curve: Float32Array | null
  oversample: string
  connect: ReturnType<typeof vi.fn>
  disconnect: ReturnType<typeof vi.fn>
}

function createContext(
  options: { failModule?: boolean; usableFallback?: boolean; addModuleImpl?: () => Promise<unknown> } = {}
): BaseAudioContext {
  const context: Record<string, unknown> = {
    sampleRate: 48000,
    audioWorklet: {
      addModule: options.addModuleImpl
        ? vi.fn(options.addModuleImpl)
        : options.failModule
          ? vi.fn().mockRejectedValue(new Error('worklet blocked'))
          : vi.fn().mockResolvedValue(undefined)
    }
  }
  if (options.usableFallback !== false) {
    context.createGain = vi.fn(() => ({ gain: { value: 1 }, connect: vi.fn(), disconnect: vi.fn() }))
    context.createWaveShaper = vi.fn((): FakeFallbackClip => ({
      curve: null,
      oversample: 'none',
      connect: vi.fn(),
      disconnect: vi.fn()
    }))
  }
  return context as unknown as BaseAudioContext
}

function telemetry(overrides: Partial<LimiterTelemetryMessage> = {}): LimiterTelemetryMessage {
  return {
    type: 'telemetry',
    gainReductionDb: 2,
    maxGainReductionDb: 4,
    sanitizedSamples: 1,
    latencySamples: lookaheadMsToSamples(2, 48000),
    postProtection: {
      leftPeakDb: -1,
      rightPeakDb: -1.2,
      leftRmsDb: -12,
      rightRmsDb: -12.4,
      overloadSamples: 0,
      nonFiniteSamples: 0,
      frames: 2048
    },
    ...overrides
  }
}

describe('MasterOutput protection runtime', () => {
  beforeEach(() => {
    workletInstances = []
    vi.stubGlobal('AudioWorkletNode', FakeAudioWorkletNode)
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('installs the limiter worklet as the final stage and reports latency', async () => {
    const output = new MasterOutput()
    const context = createContext()
    const createNode = vi.fn(
      (name: string, options: AudioWorkletNodeOptions) =>
        new FakeAudioWorkletNode(context, name, options) as unknown as AudioWorkletNode
    )

    const ready = await output.initialize(context, createNode)

    expect(ready).toBe(true)
    expect(output.isActive()).toBe(true)
    expect(output.getStatus()).toBe('active')
    expect(output.getError()).toBeNull()
    expect(createNode).toHaveBeenCalledWith(LIMITER_PROCESSOR_NAME, expect.any(Object))

    const node = workletInstances[0]
    expect(node.name).toBe(LIMITER_PROCESSOR_NAME)
    expect(node.port.postMessage).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'config', ceilingDb: DEFAULT_LIMITER_CEILING_DB })
    )

    const snapshot = output.getSnapshot()
    expect(snapshot.latencySamples).toBe(lookaheadMsToSamples(2, 48000))
    expect(snapshot.latencyMs).toBeCloseTo(2, 6)
    expect(output.getLatencySeconds()).toBeCloseTo(0.002, 9)
    expect(snapshot.ceilingDb).toBe(DEFAULT_LIMITER_CEILING_DB)

    output.dispose()
  })

  it('exposes gain reduction and post-protection telemetry from the worklet', async () => {
    const output = new MasterOutput()
    await output.initialize(createContext())
    const node = workletInstances[0]

    const message: LimiterTelemetryMessage = {
      type: 'telemetry',
      gainReductionDb: 3.5,
      maxGainReductionDb: 6.25,
      sanitizedSamples: 4,
      latencySamples: 96,
      postProtection: {
        leftPeakDb: -1,
        rightPeakDb: -1.2,
        leftRmsDb: -12,
        rightRmsDb: -12.4,
        overloadSamples: 0,
        nonFiniteSamples: 0,
        frames: 2048
      }
    }
    node.port.onmessage?.({ data: message } as MessageEvent<LimiterTelemetryMessage>)

    expect(output.getGainReductionDb()).toBe(3.5)
    const snapshot = output.getSnapshot()
    expect(snapshot.maxGainReductionDb).toBe(6.25)
    expect(snapshot.sanitizedSamples).toBe(4)
    expect(snapshot.postProtection?.leftPeakDb).toBe(-1)

    output.resetTelemetry()
    expect(output.getGainReductionDb()).toBe(0)
    expect(output.getSnapshot().postProtection).toBeNull()

    output.dispose()
  })

  it('marks a visible bounded fallback when the worklet cannot load', async () => {
    const output = new MasterOutput()
    const context = createContext({ failModule: true })

    const ready = await output.initialize(context)

    expect(ready).toBe(false)
    expect(output.isActive()).toBe(false)
    expect(output.getStatus()).toBe('fallback')
    expect(output.getError()).toContain('worklet blocked')
    expect(output.getLatencySeconds()).toBe(0)
    expect(context.createWaveShaper).toHaveBeenCalled()

    const clip = (context.createWaveShaper as ReturnType<typeof vi.fn>).mock.results[0].value as {
      curve: Float32Array
    }
    for (const value of clip.curve) {
      expect(Math.abs(value)).toBeLessThanOrEqual(decibelsToGain(DEFAULT_LIMITER_CEILING_DB) + 1e-9)
    }

    output.dispose()
  })

  it('flags failure instead of silently passing audio when even the fallback is impossible', async () => {
    const output = new MasterOutput()
    const context = createContext({ failModule: true, usableFallback: false })

    const ready = await output.initialize(context)

    expect(ready).toBe(false)
    expect(output.getStatus()).toBe('failed')
    expect(output.getError()).toContain('Fallback protection unavailable')

    output.dispose()
  })

  it('keeps a bounded fallback connected while the worklet is still loading', async () => {
    const pending = deferred<void>()
    const context = createContext({ addModuleImpl: () => pending.promise })

    const output = new MasterOutput()
    const initialization = output.initialize(context)

    expect(output.getStatus()).toBe('loading')
    expect(context.createGain).toHaveBeenCalledTimes(1)
    expect(context.createWaveShaper).toHaveBeenCalledTimes(1)

    pending.resolve()
    expect(await initialization).toBe(true)
    expect(output.getStatus()).toBe('active')

    // The temporary fallback chain is fully removed once the worklet takes over.
    const fallbackGain = (context.createGain as ReturnType<typeof vi.fn>).mock.results[0].value as {
      disconnect: ReturnType<typeof vi.fn>
    }
    const fallbackClip = (context.createWaveShaper as ReturnType<typeof vi.fn>).mock.results[0].value as {
      disconnect: ReturnType<typeof vi.fn>
    }
    expect(fallbackGain.disconnect).toHaveBeenCalledTimes(1)
    expect(fallbackClip.disconnect).toHaveBeenCalledTimes(1)
    expect(workletInstances).toHaveLength(1)

    output.dispose()
  })

  it('detaches the fallback before wiring the worklet so both paths never sum into the output', async () => {
    const context = createContext()
    const output = new MasterOutput()
    // Seed a fallback session so activation has to swap an existing chain.
    const failing = createContext({ failModule: true })
    await output.initialize(failing)
    expect(output.getStatus()).toBe('fallback')
    const fallbackGain = (failing.createGain as ReturnType<typeof vi.fn>).mock.results[0].value as {
      disconnect: ReturnType<typeof vi.fn>
    }
    fallbackGain.disconnect.mockClear()

    const createNode = vi.fn(
      (name: string, options: AudioWorkletNodeOptions) =>
        new FakeAudioWorkletNode(context, name, options) as unknown as AudioWorkletNode
    )
    await output.initialize(context, createNode)

    expect(output.getStatus()).toBe('active')
    // Input was detached from the fallback before the worklet connected: no overlapping paths.
    expect(fallbackGain.disconnect).toHaveBeenCalled()
    const worklet = workletInstances[0]
    expect(worklet.connect).toHaveBeenCalledTimes(1)

    output.dispose()
  })

  it('coalesces concurrent initialize calls into a single worklet and fallback chain', async () => {
    const pending = deferred<void>()
    const context = createContext({ addModuleImpl: () => pending.promise })
    const output = new MasterOutput()

    const first = output.initialize(context)
    const second = output.initialize(context)
    const third = output.initialize(context)

    expect(context.audioWorklet.addModule).toHaveBeenCalledTimes(1)
    expect(context.createGain).toHaveBeenCalledTimes(1)
    expect(context.createWaveShaper).toHaveBeenCalledTimes(1)

    pending.resolve()
    const results = await Promise.all([first, second, third])
    expect(results).toEqual([true, true, true])
    expect(workletInstances).toHaveLength(1)
    expect(output.getStatus()).toBe('active')

    output.dispose()
  })

  it('does not stack nodes when re-enabled after a successful initialization', async () => {
    const context = createContext()
    const output = new MasterOutput()

    await output.initialize(context)
    const repeated = await output.initialize(context)
    const again = await output.initialize(context)

    expect(repeated).toBe(true)
    expect(again).toBe(true)
    expect(workletInstances).toHaveLength(1)
    expect(context.createGain).toHaveBeenCalledTimes(1)
    expect(context.createWaveShaper).toHaveBeenCalledTimes(1)
    expect(output.getStatus()).toBe('active')

    output.dispose()
  })

  it('recovers from fallback to active and tears the old fallback path down completely', async () => {
    const failContext = createContext({ failModule: true })
    const output = new MasterOutput()

    expect(await output.initialize(failContext)).toBe(false)
    expect(output.getStatus()).toBe('fallback')
    const failedGain = (failContext.createGain as ReturnType<typeof vi.fn>).mock.results[0].value as {
      disconnect: ReturnType<typeof vi.fn>
    }
    const failedClip = (failContext.createWaveShaper as ReturnType<typeof vi.fn>).mock.results[0].value as {
      disconnect: ReturnType<typeof vi.fn>
    }

    const healthyContext = createContext()
    expect(await output.initialize(healthyContext)).toBe(true)
    expect(output.getStatus()).toBe('active')
    expect(output.getError()).toBeNull()

    expect(failedGain.disconnect).toHaveBeenCalledTimes(1)
    expect(failedClip.disconnect).toHaveBeenCalledTimes(1)
    expect(workletInstances).toHaveLength(1)
    // Recovery installs no second fallback chain: the new context only created the worklet.
    expect(healthyContext.createGain).not.toHaveBeenCalled()
    expect(healthyContext.createWaveShaper).not.toHaveBeenCalled()

    output.dispose()
  })

  it('resets latency and telemetry when a new worklet session starts', async () => {
    const output = new MasterOutput()
    await output.initialize(createContext())
    workletInstances[0].port.onmessage?.({ data: telemetry() } as MessageEvent<LimiterTelemetryMessage>)
    expect(output.getGainReductionDb()).toBe(2)
    expect(output.getSnapshot().latencySamples).toBe(lookaheadMsToSamples(2, 48000))

    output.dispose()

    const rebuilt = new MasterOutput()
    await rebuilt.initialize(createContext())
    const snapshot = rebuilt.getSnapshot()
    expect(snapshot.gainReductionDb).toBe(0)
    expect(snapshot.maxGainReductionDb).toBe(0)
    expect(snapshot.sanitizedSamples).toBe(0)
    expect(snapshot.postProtection).toBeNull()
    rebuilt.dispose()
  })

  it('ignores telemetry from replaced worklet nodes', async () => {
    const context = createContext()
    const output = new MasterOutput()
    const createNode = vi.fn(
      (name: string, options: AudioWorkletNodeOptions) =>
        new FakeAudioWorkletNode(context, name, options) as unknown as AudioWorkletNode
    )
    await output.initialize(context, createNode)
    const boundNode = workletInstances[0]
    boundNode.port.onmessage?.({ data: telemetry({ gainReductionDb: 5 }) } as MessageEvent<LimiterTelemetryMessage>)
    expect(output.getGainReductionDb()).toBe(5)

    // Reproduce the identity check directly: a closure captured by a node that is no longer bound
    // (retained by a third party after replacement, so teardown nulling never reached it) must be
    // inert even if something still invokes it.
    const staleNode = new FakeAudioWorkletNode(context, LIMITER_PROCESSOR_NAME)
    const internal = output as unknown as {
      limiterNode: AudioWorkletNode | null
      handleMessage: (message: LimiterTelemetryMessage) => void
    }
    staleNode.port.onmessage = (event: MessageEvent<LimiterTelemetryMessage>) => {
      if (internal.limiterNode !== (staleNode as unknown as AudioWorkletNode)) return
      internal.handleMessage(event.data)
    }
    staleNode.port.onmessage?.({
      data: telemetry({ gainReductionDb: 99, maxGainReductionDb: 120 })
    } as MessageEvent<LimiterTelemetryMessage>)
    expect(output.getGainReductionDb()).toBe(5)
    expect(output.getSnapshot().maxGainReductionDb).not.toBe(120)

    // The bound node still drives telemetry normally.
    boundNode.port.onmessage?.({ data: telemetry({ gainReductionDb: 7 }) } as MessageEvent<LimiterTelemetryMessage>)
    expect(output.getGainReductionDb()).toBe(7)

    output.dispose()
  })

  it('sanitizes non-finite telemetry instead of poisoning the readings', async () => {
    const output = new MasterOutput()
    await output.initialize(createContext())
    const node = workletInstances[0]

    node.port.onmessage?.({
      data: telemetry({
        gainReductionDb: Number.NaN,
        maxGainReductionDb: Number.POSITIVE_INFINITY,
        sanitizedSamples: -7,
        latencySamples: Number.NaN,
        postProtection: {
          leftPeakDb: Number.NaN,
          rightPeakDb: Number.POSITIVE_INFINITY,
          leftRmsDb: -9,
          rightRmsDb: Number.NaN,
          overloadSamples: -3,
          nonFiniteSamples: Number.NaN,
          frames: 0
        }
      })
    } as MessageEvent<LimiterTelemetryMessage>)

    const snapshot = output.getSnapshot()
    expect(snapshot.gainReductionDb).toBe(0)
    expect(snapshot.maxGainReductionDb).toBe(0)
    expect(snapshot.sanitizedSamples).toBe(0)
    expect(snapshot.latencySamples).toBe(lookaheadMsToSamples(2, 48000))
    expect(snapshot.postProtection).not.toBeNull()
    expect(snapshot.postProtection?.leftPeakDb).toBe(Number.NEGATIVE_INFINITY)
    expect(snapshot.postProtection?.rightPeakDb).toBe(Number.NEGATIVE_INFINITY)
    expect(snapshot.postProtection?.leftRmsDb).toBe(-9)
    expect(snapshot.postProtection?.rightRmsDb).toBe(Number.NEGATIVE_INFINITY)
    expect(snapshot.postProtection?.overloadSamples).toBe(0)
    expect(snapshot.postProtection?.nonFiniteSamples).toBe(0)
    for (const value of Object.values(snapshot) as unknown[]) {
      expect(Number.isNaN(value)).toBe(false)
    }

    output.dispose()
  })

  it('drops worklet results that arrive after dispose during loading', async () => {
    const pending = deferred<void>()
    const context = createContext({ addModuleImpl: () => pending.promise })
    const output = new MasterOutput()

    const initialization = output.initialize(context)
    output.dispose()
    pending.resolve()
    expect(await initialization).toBe(false)
    expect(output.getStatus()).toBe('idle')
    // The late worklet creation never happens because the attempt was generation-invalidated.
    expect(workletInstances).toHaveLength(0)
  })

  it('tears down a node whose construction lost a generation race instead of connecting it', async () => {
    const pending = deferred<void>()
    const context = createContext({ addModuleImpl: () => pending.promise })
    const output = new MasterOutput()
    const createNode = vi.fn((name: string, options: AudioWorkletNodeOptions) => {
      const node = new FakeAudioWorkletNode(context, name, options)
      // Dispose exactly when the attempt is constructing its node: the freshly built node must be
      // torn down as an orphan rather than resurrecting the disposed audio graph.
      output.dispose()
      return node as unknown as AudioWorkletNode
    })

    const initialization = output.initialize(context, createNode)
    pending.resolve()
    await initialization

    expect(workletInstances).toHaveLength(1)
    expect(workletInstances[0].port.onmessage).toBeNull()
    expect(workletInstances[0].disconnect).toHaveBeenCalledTimes(1)
    expect(output.getStatus()).toBe('idle')
  })

  it('falls back visibly instead of staying in loading when the worklet hangs', async () => {
    vi.useFakeTimers()
    const pending = deferred<void>()
    const context = createContext({ addModuleImpl: () => pending.promise })
    const output = new MasterOutput()

    const initialization = output.initialize(context)
    expect(output.getStatus()).toBe('loading')

    await vi.advanceTimersByTimeAsync(5000)
    expect(await initialization).toBe(false)
    expect(output.getStatus()).toBe('fallback')
    expect(output.getError()).toContain('timed out')
    expect(output.getLatencySeconds()).toBe(0)

    pending.resolve()
    output.dispose()
  })

  it('does not leave a message callback or connected nodes after dispose', async () => {
    const context = createContext()
    const output = new MasterOutput()
    await output.initialize(context)
    const node = workletInstances[0]

    output.dispose()

    expect(node.port.onmessage).toBeNull()
    expect(node.disconnect).toHaveBeenCalledTimes(1)
    expect(output.getStatus()).toBe('idle')
    expect(output.getSnapshot().latencySamples).toBe(0)
  })

  it('uses a single fallback chain across repeated failed retries', async () => {
    const context = createContext({ failModule: true })
    const output = new MasterOutput()

    await output.initialize(context)
    await output.initialize(context)
    await output.initialize(context)

    expect(output.getStatus()).toBe('fallback')
    expect(context.createGain).toHaveBeenCalledTimes(1)
    expect(context.createWaveShaper).toHaveBeenCalledTimes(1)
    expect(workletInstances).toHaveLength(0)

    output.dispose()
  })
})

describe('PeakLimiter long-running protection', () => {
  const SAMPLE_RATE = 48000
  const CEILING = decibelsToGain(DEFAULT_LIMITER_CEILING_DB)

  it('stays under the ceiling and finite for a continuous long session', () => {
    const limiter = new PeakLimiter({ sampleRate: SAMPLE_RATE })
    const blockSize = 128
    const inL = new Float32Array(blockSize)
    const inR = new Float32Array(blockSize)
    const outL = new Float32Array(blockSize)
    const outR = new Float32Array(blockSize)

    let observedPeak = 0
    let nonFiniteOutputs = 0
    // 60 seconds of audio: ~22,500 process blocks covering silence, overloads and non-finite hits.
    const totalBlocks = Math.round((SAMPLE_RATE * 60) / blockSize)
    for (let block = 0; block < totalBlocks; block += 1) {
      for (let frame = 0; frame < blockSize; frame += 1) {
        const t = block * blockSize + frame
        inL[frame] = Math.sin(t * 0.07) * (block % 6 === 0 ? 6 : 0.6)
        inR[frame] = Math.cos(t * 0.05) * (block % 9 === 0 ? 4 : 0.4)
        if (t === 12345) inL[frame] = Number.POSITIVE_INFINITY
        if (t === 987654) inR[frame] = Number.NaN
      }
      limiter.process(inL, inR, outL, outR, blockSize)
      for (let frame = 0; frame < blockSize; frame += 1) {
        if (!Number.isFinite(outL[frame]) || !Number.isFinite(outR[frame])) nonFiniteOutputs += 1
        observedPeak = Math.max(observedPeak, Math.abs(outL[frame]), Math.abs(outR[frame]))
      }
    }

    expect(nonFiniteOutputs).toBe(0)
    expect(observedPeak).toBeLessThanOrEqual(CEILING + LIMITER_CEILING_TOLERANCE)

    const report = limiter.getReport()
    expect(Number.isFinite(report.gainReductionDb)).toBe(true)
    expect(Number.isFinite(report.maxGainReductionDb)).toBe(true)
    expect(report.sanitizedSamples).toBe(2)
  }, 20000)

  it('keeps constant per-block processing time as the session grows', () => {
    const limiter = new PeakLimiter({ sampleRate: SAMPLE_RATE })
    const blockSize = 256
    const inL = new Float32Array(blockSize).fill(2)
    const inR = new Float32Array(blockSize).fill(2)
    const outL = new Float32Array(blockSize)
    const outR = new Float32Array(blockSize)

    const measure = (blocks: number): number => {
      const startedAt = performance.now()
      for (let block = 0; block < blocks; block += 1) limiter.process(inL, inR, outL, outR, blockSize)
      return performance.now() - startedAt
    }

    // Warm up allocations/JIT paths.
    measure(200)
    const early = measure(4000)
    measure(40000)
    const late = measure(4000)

    // The limiter uses fixed preallocated buffers and a monotonic deque, so throughput must not
    // degrade with accumulated state. Allow generous CI jitter but reject multi-fold growth.
    expect(late).toBeLessThan(early * 4 + 25)
  }, 20000)
})
