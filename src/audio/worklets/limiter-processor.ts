import {
  accumulateStereoSamples,
  createStereoMeterMeasurements,
  toStereoMeterReading,
  type StereoMeterReading
} from '../../core/audio-analysis/stereo-metering'
import { PeakLimiter, type PeakLimiterReport } from '../../core/audio-dsp/peak-limiter'
import { LIMITER_PROCESSOR_NAME, type LimiterInboundMessage, type LimiterTelemetryMessage } from './limiter-message'

declare abstract class AudioWorkletProcessor {
  readonly port: MessagePort
}

declare function registerProcessor(name: string, processor: typeof AudioWorkletProcessor): void
declare const sampleRate: number

/**
 * Guarantees the telemetry crossing the worklet boundary can never poison the main-thread
 * readings with NaN or Infinity. Silence is reported as -Infinity dB by convention; every other
 * invalid scalar collapses to a safe neutral value.
 */
function sanitizeReport(
  report: PeakLimiterReport
): Pick<LimiterTelemetryMessage, 'gainReductionDb' | 'maxGainReductionDb' | 'sanitizedSamples' | 'latencySamples'> {
  const nonNegative = (value: number): number => (Number.isFinite(value) && value >= 0 ? Math.floor(value) : 0)
  return {
    gainReductionDb: Number.isFinite(report.gainReductionDb) ? Math.max(0, report.gainReductionDb) : 0,
    maxGainReductionDb: Number.isFinite(report.maxGainReductionDb) ? Math.max(0, report.maxGainReductionDb) : 0,
    sanitizedSamples: nonNegative(report.sanitizedSamples),
    latencySamples: nonNegative(report.latencySamples)
  }
}

function sanitizeReading(reading: StereoMeterReading): StereoMeterReading {
  const db = (value: number): number =>
    Number.isFinite(value) || value === Number.NEGATIVE_INFINITY ? value : Number.NEGATIVE_INFINITY
  const count = (value: number): number => (Number.isFinite(value) && value >= 0 ? Math.floor(value) : 0)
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

class PeakLimiterProcessor extends AudioWorkletProcessor {
  private limiter = new PeakLimiter({ sampleRate })
  private measurements = createStereoMeterMeasurements()
  private framesSinceReport = 0

  constructor() {
    super()
    this.port.onmessage = (event: MessageEvent<LimiterInboundMessage>) => {
      const message = event.data
      if (message?.type === 'config') {
        this.limiter.setCeilingDb(message.ceilingDb)
        this.limiter.setReleaseMs(message.releaseMs)
      }
    }
  }

  process(inputs: Float32Array[][], outputs: Float32Array[][]): boolean {
    const input = inputs[0] ?? []
    const output = outputs[0] ?? []
    const frameCount = output[0]?.length ?? 0
    if (frameCount === 0) return true

    const inputLeft = input[0]?.length ? input[0] : undefined
    const inputRight = input[1]?.length ? input[1] : undefined

    const outputLeft = output[0]
    const outputRight = output[1] ?? outputLeft

    this.limiter.process(inputLeft, inputRight, outputLeft, outputRight, frameCount)
    for (let channel = 2; channel < output.length; channel += 1) output[channel].fill(0)

    accumulateStereoSamples(this.measurements, outputLeft, outputRight)
    this.framesSinceReport += frameCount
    if (this.framesSinceReport >= sampleRate / 25) {
      const report = this.limiter.getReport()
      const safeReport = sanitizeReport(report)
      const message: LimiterTelemetryMessage = {
        type: 'telemetry',
        ...safeReport,
        postProtection: sanitizeReading(toStereoMeterReading(this.measurements))
      }
      this.port.postMessage(message)
      this.limiter.resetReport()
      this.measurements = createStereoMeterMeasurements()
      this.framesSinceReport = 0
    }
    return true
  }
}

registerProcessor(LIMITER_PROCESSOR_NAME, PeakLimiterProcessor)
