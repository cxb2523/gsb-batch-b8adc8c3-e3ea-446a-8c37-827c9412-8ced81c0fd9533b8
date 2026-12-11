import * as Tone from 'tone'
import limiterProcessorUrl from '../worklets/limiter-processor.ts?worker&url'
import {
  LIMITER_PROCESSOR_NAME,
  type LimiterInboundMessage,
  type LimiterTelemetryMessage
} from '../worklets/limiter-message'
import type { StereoMeterReading } from '../../core/audio-analysis/stereo-metering'
import type { WorkletNodeFactory } from './metering'
import { decibelsToGain } from '../../core/audio/gain-staging'
import {
  clampLimiterCeilingDb,
  clampLimiterLookaheadMs,
  clampLimiterReleaseMs,
  createCeilingClipCurve,
  DEFAULT_LIMITER_CEILING_DB,
  DEFAULT_LIMITER_LOOKAHEAD_MS,
  DEFAULT_LIMITER_RELEASE_MS,
  FALLBACK_PROTECTION_GAIN,
  lookaheadMsToSamples
} from '../../core/audio-dsp/peak-limiter'

export type OutputProtectionStatus = 'idle' | 'loading' | 'active' | 'fallback' | 'failed'

export interface MasterOutputOptions {
  ceilingDb?: number
  releaseMs?: number
  lookaheadMs?: number
}

export interface OutputProtectionSnapshot {
  status: OutputProtectionStatus
  error: string | null
  ceilingDb: number
  latencySamples: number
  latencyMs: number
  gainReductionDb: number
  maxGainReductionDb: number
  sanitizedSamples: number
  postProtection: StereoMeterReading | null
}

/**
 * A worklet module load that never settles must not leave the stage in "loading" forever, because
 * the raw signal would then pass through unbounded. Past this budget the bounded fallback becomes
 * the visible, permanent result of the attempt.
 */
const PROTECTION_LOAD_TIMEOUT_MS = 5000

/**
 * Final, always-on stereo output protection. This is the last processing stage before the
 * single destination; only unity or attenuating stages may follow it.
 *
 * Lifecycle invariants:
 * - Exactly one protection path is ever connected: either the limiter worklet (`active`) or the
 *   fixed-attenuation plus hard-ceiling fallback (`fallback`). While a worklet loads, the fallback
 *   is installed first so the signal is never silently unprotected, then atomically replaced.
 * - Concurrent or repeated `initialize` calls share one in-flight attempt and can never stack
 *   nodes or message callbacks. Every attempt is generation-tagged; late results from a superseded
 *   or disposed attempt are discarded and their nodes are torn down.
 * - Telemetry is accepted only from the currently bound node and sanitized against non-finite
 *   values; latency and readings are reset whenever a new session begins.
 */
export class MasterOutput {
  readonly input: Tone.Gain
  readonly output: Tone.Gain

  private readonly ceilingDb: number
  private readonly lookaheadMs: number
  private releaseMs: number

  private status: OutputProtectionStatus = 'idle'
  private error: string | null = null
  private limiterNode: AudioWorkletNode | null = null
  private fallbackGain: GainNode | null = null
  private fallbackClip: WaveShaperNode | null = null

  private latencySamples = 0
  private sampleRate = 0
  private gainReductionDb = 0
  private maxGainReductionDb = 0
  private sanitizedSamples = 0
  private postProtection: StereoMeterReading | null = null

  /** Coalesces concurrent initialize() calls onto a single in-flight attempt. */
  private initialization: Promise<boolean> | null = null
  /** Bumped on every attempt and on dispose; only the latest generation may mutate the graph. */
  private generation = 0
  private disposed = false
  private loadTimer: ReturnType<typeof setTimeout> | null = null

  constructor(options: MasterOutputOptions = {}) {
    this.input = new Tone.Gain(1)
    this.output = new Tone.Gain(1)
    this.input.connect(this.output)
    this.ceilingDb = clampLimiterCeilingDb(options.ceilingDb ?? DEFAULT_LIMITER_CEILING_DB)
    this.releaseMs = clampLimiterReleaseMs(options.releaseMs ?? DEFAULT_LIMITER_RELEASE_MS)
    this.lookaheadMs = clampLimiterLookaheadMs(options.lookaheadMs ?? DEFAULT_LIMITER_LOOKAHEAD_MS)
  }

  async initialize(context: BaseAudioContext, createNode?: WorkletNodeFactory): Promise<boolean> {
    if (this.disposed) return false
    if (this.status === 'active') return true
    // Repeated or simultaneous enable while an attempt is running shares that attempt, so a second
    // caller can never install a second worklet or a second fallback chain.
    if (this.initialization) return this.initialization

    const generation = (this.generation += 1)
    this.initialization = this.runInitialization(context, createNode, generation)
    try {
      return await this.initialization
    } finally {
      // Only the latest attempt owns the shared in-flight slot; a newer attempt replaces it.
      if (this.generation === generation) this.initialization = null
    }
  }

  private async runInitialization(
    context: BaseAudioContext,
    createNode: WorkletNodeFactory | undefined,
    generation: number
  ): Promise<boolean> {
    this.status = 'loading'
    this.error = null
    this.resetTelemetry()
    this.sampleRate = Number.isFinite(context.sampleRate) && context.sampleRate > 0 ? context.sampleRate : 0
    this.latencySamples = lookaheadMsToSamples(this.lookaheadMs, context.sampleRate)

    // Install a bounded fallback before any asynchronous work: the signal stays clipped even if
    // the worklet load hangs or the context is torn down mid-flight. Reuse an existing fallback
    // instead of stacking a second one when retrying after a previous failure.
    this.installFallback(context, 'Output protection worklet is loading.')

    const timeout = new Promise<'timeout'>((resolve) => {
      this.loadTimer = setTimeout(() => resolve('timeout'), PROTECTION_LOAD_TIMEOUT_MS)
    })

    try {
      const worklet = (context as BaseAudioContext & { audioWorklet?: AudioWorklet }).audioWorklet
      if (!worklet) throw new Error('AudioWorklet is not available in this audio context.')

      const load = worklet.addModule(limiterProcessorUrl).then(
        () => 'loaded' as const,
        (cause: unknown) => {
          throw cause instanceof Error ? cause : new Error(String(cause))
        }
      )
      const outcome = await Promise.race([load, timeout])
      if (this.disposed || this.generation !== generation) return this.isActive()
      if (outcome === 'timeout') {
        throw new Error('Output protection worklet timed out while loading.')
      }
      this.clearLoadTimer()

      const nodeOptions: AudioWorkletNodeOptions = {
        channelCount: 2,
        channelCountMode: 'explicit',
        channelInterpretation: 'speakers',
        numberOfInputs: 1,
        numberOfOutputs: 1,
        outputChannelCount: [2]
      }
      const node = createNode
        ? createNode(LIMITER_PROCESSOR_NAME, nodeOptions)
        : new AudioWorkletNode(context, LIMITER_PROCESSOR_NAME, nodeOptions)

      // A dispose() or a newer attempt during node construction wins; destroy the orphan instead
      // of resurrecting a stale graph.
      if (this.disposed || this.generation !== generation) {
        this.teardownNode(node)
        return this.isActive()
      }

      node.port.onmessage = (event: MessageEvent<LimiterTelemetryMessage>) => {
        // Only the currently bound node may drive readings; callbacks from replaced nodes are
        // dropped so a previous session can never overwrite live telemetry.
        if (this.limiterNode !== node) return
        this.handleMessage(event.data)
      }
      const config: LimiterInboundMessage = {
        type: 'config',
        ceilingDb: this.ceilingDb,
        releaseMs: this.releaseMs
      }
      node.port.postMessage(config)

      this.activateNode(node, generation)
      return true
    } catch (cause) {
      this.clearLoadTimer()
      if (this.disposed || this.generation !== generation) return this.isActive()
      this.engageFallbackFailure(context, cause)
      return false
    }
  }

  isActive(): boolean {
    return this.status === 'active'
  }

  getStatus(): OutputProtectionStatus {
    return this.status
  }

  getError(): string | null {
    return this.error
  }

  getCeilingDb(): number {
    return this.ceilingDb
  }

  setReleaseMs(milliseconds: number): void {
    this.releaseMs = clampLimiterReleaseMs(milliseconds)
    if (this.limiterNode) {
      const config: LimiterInboundMessage = {
        type: 'config',
        ceilingDb: this.ceilingDb,
        releaseMs: this.releaseMs
      }
      this.limiterNode.port.postMessage(config)
    }
  }

  getLatencySeconds(): number {
    if (!this.latencySamples || this.sampleRate <= 0) return 0
    return this.latencySamples / this.sampleRate
  }

  getGainReductionDb(): number {
    return this.gainReductionDb
  }

  getSnapshot(): OutputProtectionSnapshot {
    return {
      status: this.status,
      error: this.error,
      ceilingDb: this.ceilingDb,
      latencySamples: this.latencySamples,
      latencyMs: this.sampleRate > 0 ? (this.latencySamples / this.sampleRate) * 1000 : 0,
      gainReductionDb: this.gainReductionDb,
      maxGainReductionDb: this.maxGainReductionDb,
      sanitizedSamples: this.sanitizedSamples,
      postProtection: this.postProtection
    }
  }

  resetTelemetry(): void {
    this.gainReductionDb = 0
    this.maxGainReductionDb = 0
    this.sanitizedSamples = 0
    this.postProtection = null
  }

  /**
   * Inserts the bounded fallback chain (fixed attenuation plus hard ceiling clip) between input
   * and output. Idempotent: an already connected chain is left untouched so retries cannot stack
   * duplicate gain or waveshaper stages.
   */
  private installFallback(context: BaseAudioContext, reason: string): void {
    if (this.fallbackGain && this.fallbackClip) {
      this.status = 'loading'
      this.error = reason
      return
    }

    try {
      this.input.disconnect()
    } catch {
      // Already disconnected or empty.
    }

    try {
      const gain = context.createGain()
      gain.gain.value = FALLBACK_PROTECTION_GAIN
      const clip = context.createWaveShaper()
      clip.curve = createCeilingClipCurve(decibelsToGain(this.ceilingDb))
      clip.oversample = 'none'

      this.input.connect(gain as unknown as Tone.ToneAudioNode)
      gain.connect(clip)
      clip.connect(this.output.input as unknown as AudioNode)

      this.fallbackGain = gain
      this.fallbackClip = clip
      this.limiterNode = null
      this.latencySamples = 0
      this.status = 'loading'
      this.error = reason
    } catch (fallbackCause) {
      // Only reachable with an unusable audio context; keep the fault visible and never silent.
      this.status = 'failed'
      this.error = `${reason} Fallback protection unavailable: ${
        fallbackCause instanceof Error ? fallbackCause.message : String(fallbackCause)
      }`
    }
  }

  /** Promotes the fallback (already connected) into the visible degraded result of a failed load. */
  private engageFallbackFailure(context: BaseAudioContext, cause: unknown): void {
    const reason = cause instanceof Error ? cause.message : String(cause)
    if (this.fallbackGain && this.fallbackClip) {
      this.limiterNode = null
      this.latencySamples = 0
      this.resetTelemetry()
      this.status = 'fallback'
      this.error = reason
      return
    }
    // A failed status means an earlier attempt already proved the fallback unusable; keep that
    // detailed, visible fault instead of masking it with a generic message.
    if (this.status === 'failed') return
    this.installFallback(context, reason)
    if (this.fallbackGain && this.fallbackClip) {
      this.status = 'fallback'
      this.error = reason
    }
  }

  /**
   * Swaps the connected fallback chain for the worklet. The fallback input is detached before the
   * worklet is wired, so the two paths can never sum into the output (which would overshoot the
   * ceiling). The whole sequence runs synchronously inside one main-thread task, so no rendered
   * audio block ever passes through an unprotected or doubled graph.
   */
  private activateNode(node: AudioWorkletNode, generation: number): void {
    if (this.generation !== generation || this.disposed) return

    // 1. Stop the input feeding the fallback without touching the worklet not yet attached.
    this.detachInputFromFallback()
    // 2. Insert the worklet as the single path from input to output.
    this.input.connect(node as unknown as Tone.ToneAudioNode)
    node.connect(this.output.input as unknown as AudioNode)
    // 3. Release every node of the previous fallback session.
    this.teardownFallback()

    const previous = this.limiterNode
    this.limiterNode = node
    if (previous && previous !== node) this.teardownNode(previous)

    // Fresh session values: latency comes from this node's telemetry; old readings never carry over.
    this.resetTelemetry()
    this.latencySamples = lookaheadMsToSamples(this.lookaheadMs, this.sampleRate)
    this.status = 'active'
    this.error = null
  }

  /** Removes only the input-to-fallback connection, leaving the chain internals intact for teardown. */
  private detachInputFromFallback(): void {
    if (!this.fallbackGain) return
    try {
      this.input.disconnect(this.fallbackGain as unknown as Tone.ToneAudioNode)
    } catch {
      // The connection was already removed.
    }
  }

  private teardownFallback(): void {
    const { fallbackGain, fallbackClip } = this
    this.fallbackGain = null
    this.fallbackClip = null
    try {
      fallbackGain?.disconnect()
    } catch {
      // Already disconnected.
    }
    try {
      fallbackClip?.disconnect()
    } catch {
      // Already disconnected.
    }
  }

  private teardownNode(node: AudioWorkletNode): void {
    try {
      node.port.onmessage = null
    } catch {
      // Port may already be closed.
    }
    try {
      node.disconnect()
    } catch {
      // Already disconnected.
    }
  }

  private clearLoadTimer(): void {
    if (this.loadTimer !== null) {
      clearTimeout(this.loadTimer)
      this.loadTimer = null
    }
  }

  private handleMessage(message: LimiterTelemetryMessage): void {
    if (message?.type !== 'telemetry') return

    // Defensive sanitization: a malformed report must never inject NaN/Infinity into the readings.
    this.gainReductionDb = Number.isFinite(message.gainReductionDb) ? Math.max(0, message.gainReductionDb) : 0
    this.maxGainReductionDb = Number.isFinite(message.maxGainReductionDb)
      ? Math.max(this.maxGainReductionDb, Math.max(0, message.maxGainReductionDb))
      : this.maxGainReductionDb
    this.sanitizedSamples =
      Number.isFinite(message.sanitizedSamples) && message.sanitizedSamples >= 0
        ? Math.floor(message.sanitizedSamples)
        : this.sanitizedSamples
    this.latencySamples =
      Number.isFinite(message.latencySamples) && message.latencySamples >= 0
        ? Math.floor(message.latencySamples)
        : this.latencySamples
    this.postProtection = this.sanitizeReading(message.postProtection)
  }

  private sanitizeReading(reading: StereoMeterReading | undefined): StereoMeterReading | null {
    if (!reading) return null
    const db = (value: unknown): number =>
      typeof value === 'number' && (Number.isFinite(value) || value === Number.NEGATIVE_INFINITY) ? value : -Infinity
    const count = (value: unknown): number =>
      typeof value === 'number' && Number.isFinite(value) && value >= 0 ? Math.floor(value) : 0
    return {
      leftPeakDb: db(reading.leftPeakDb),
      rightPeakDb: db(reading.rightPeakDb),
      leftRmsDb: db(reading.leftRmsDb),
      rightRmsDb: db(reading.rightRmsDb),
      overloadSamples: count(reading.overloadSamples),
      nonFiniteSamples: count(reading.nonFiniteSamples),
      frames: count(reading.frames)
    }
  }

  dispose(): void {
    if (this.disposed) return
    this.disposed = true
    this.generation += 1
    this.clearLoadTimer()
    this.initialization = null

    if (this.limiterNode) {
      this.teardownNode(this.limiterNode)
      this.limiterNode = null
    }
    this.teardownFallback()
    this.resetTelemetry()
    this.latencySamples = 0
    this.status = 'idle'
    this.error = null

    this.input.dispose()
    this.output.dispose()
  }
}
