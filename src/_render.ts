/// <reference path="./env.d.ts" />
import { ContextNotReadyError, SeslenError } from "./errors.ts"
import type { PlayOptions, SoundFactory, SoundSource } from "./_types.ts"

/**
 * Render a `SoundSource` to a 16-bit PCM WAV `Blob` via `OfflineAudioContext`.
 *
 * Rendering is fully independent from live playback: it never reads the live
 * master volume / mute / bus state, never touches a live `AudioContext`, and
 * never stops a playing handle. The graph is built from a *snapshot* of
 * `opts` taken when the call is made, so mutating the options object (or
 * changing the live mixer) while the render is in flight cannot leak into the
 * result.
 *
 * - Synthesised factories run inside the offline context, so the recipe is
 *   captured 1:1. `gain`, `rate` and `detune` are applied by the recipe itself
 *   (as they are live); `pan` is applied by a wrapper `StereoPannerNode`.
 *   Factories are one-shot recipes, so `loop` / `sprite` do not apply to them.
 * - URL sources are fetched + decoded into the offline context (or reuse the
 *   live decode cache when one exists) and get the full `gain` / `pan` /
 *   `rate` / `detune` / `loop` / `sprite` treatment.
 * - Decoded buffers are copied straight into the offline graph with the same
 *   full parameter set.
 *
 * `durationSeconds` defaults to 2 s. Lengthen it for longer presets like
 * `victory` or for sounds with reverb tails.
 *
 * Every node created here is disconnected in a `finally` block, so repeated
 * renders do not accumulate graph nodes. The returned `Blob` is the only
 * value that escapes the call.
 */
export async function renderToWav(
  source: SoundSource,
  loadBuffer: (url: string, ctx: OfflineAudioContext) => Promise<AudioBuffer>,
  opts: PlayOptions & { durationSeconds?: number; sampleRate?: number; channels?: number } = {},
): Promise<unknown> {
  if (typeof OfflineAudioContext === "undefined") {
    throw new ContextNotReadyError("seslen: OfflineAudioContext is not available")
  }
  if (typeof Blob === "undefined") {
    throw new SeslenError("seslen: Blob is not available in this runtime")
  }

  // Snapshot the call's parameters up front. A caller mutating its options
  // object — or the live mixer changing mid-render — must not affect an
  // already-started export.
  const snapshot = snapshotOptions(opts)
  const sampleRate = Math.max(8000, Math.floor(snapshot.sampleRate ?? 44100))
  const channels = Math.max(1, Math.floor(snapshot.channels ?? 2))
  const seconds = Math.max(0.05, snapshot.durationSeconds ?? 2)
  const length = Math.max(1, Math.floor(seconds * sampleRate))
  const offline = new OfflineAudioContext(channels, length, sampleRate)

  // Track every node this function owns so it can be released afterwards.
  const owned: AudioNode[] = []
  let rendered: AudioBuffer | null = null

  try {
    const pan = snapshot.pan ?? 0
    let output: AudioNode = offline.destination
    if (pan !== 0 && typeof offline.createStereoPanner === "function") {
      const panner = track(owned, offline.createStereoPanner())
      panner.pan.value = clampPan(pan)
      panner.connect(offline.destination)
      output = panner
    }

    if (typeof source === "function") {
      // The recipe applies gain / rate / detune itself. Route it through the
      // panner (when present) so pan still applies to synthesised presets.
      ;(source as SoundFactory)(offline as unknown as AudioContext, output, snapshot)
    } else if (typeof source === "string") {
      const buffer = await loadBuffer(source, offline)
      const src = buildBufferSource(offline, owned, buffer, snapshot, seconds)
      src.node.connect(src.gain).connect(output)
      startBufferSource(src.node, snapshot)
    } else {
      const src = buildBufferSource(offline, owned, source, snapshot, seconds)
      src.node.connect(src.gain).connect(output)
      startBufferSource(src.node, snapshot)
    }

    try {
      rendered = await offline.startRendering()
    } catch (cause) {
      throw new SeslenError("seslen: offline render failed", { cause })
    }

    const wav = encodeWav(rendered)
    return new Blob([wav], { type: "audio/wav" })
  } finally {
    // Drop the graph so no nodes survive the call. Disconnecting is
    // best-effort — a node may already be torn down by the offline engine.
    for (const node of owned) {
      try {
        node.disconnect()
      } catch {
        // ignore — already disconnected / collected
      }
    }
    owned.length = 0
    rendered = null
  }
}

interface BufferedGraph {
  node: AudioBufferSourceNode
  gain: GainNode
}

/** Build (but don't wire) a buffer source + gain chain for the offline graph. */
function buildBufferSource(
  offline: OfflineAudioContext,
  owned: AudioNode[],
  buffer: AudioBuffer,
  opts: PlayOptions,
  totalSeconds: number,
): BufferedGraph {
  const node = track(owned, offline.createBufferSource())
  node.buffer = buffer
  node.loop = opts.loop ?? false
  node.playbackRate.value = opts.rate ?? 1
  node.detune.value = opts.detune ?? 0

  const gain = track(owned, offline.createGain())
  const target = clamp01(opts.gain ?? 1)
  const fadeIn = Math.max(0, opts.fadeIn ?? 0)
  if (fadeIn > 0) {
    gain.gain.setValueAtTime(0.0001, 0)
    gain.gain.linearRampToValueAtTime(
      target === 0 ? 0.0001 : target,
      Math.min(fadeIn, totalSeconds),
    )
  } else {
    gain.gain.value = target
  }

  return { node, gain }
}

/** Start a buffer source honoring sprites and loops. */
function startBufferSource(node: AudioBufferSourceNode, opts: PlayOptions): void {
  const sprite = opts.sprite
  if (sprite) {
    const offset = Math.max(0, sprite[0])
    const duration = Math.max(0, sprite[1])
    if (node.loop) {
      // With looping, `start(when, offset, duration)` is not portable; use
      // the loop region instead so the sprite slice repeats for the whole
      // render.
      node.loopStart = offset
      node.loopEnd = offset + duration
      node.start(0, offset)
    } else {
      node.start(0, offset, duration)
    }
    return
  }
  node.start(0)
}

function track<T extends AudioNode>(owned: AudioNode[], node: T): T {
  owned.push(node)
  return node
}

/** Copy the caller's options so later mutations cannot alter the render. */
function snapshotOptions<
  T extends PlayOptions & { durationSeconds?: number; sampleRate?: number; channels?: number },
>(opts: T): T {
  const out = { ...opts } as T
  if (opts.sprite) out.sprite = [opts.sprite[0], opts.sprite[1]] as readonly [number, number]
  return out
}

/** Encode an `AudioBuffer` to a 16-bit little-endian PCM WAV `ArrayBuffer`. */
export function encodeWav(buffer: AudioBuffer): ArrayBuffer {
  const numChannels = buffer.numberOfChannels
  const sampleRate = buffer.sampleRate
  const numFrames = buffer.length
  const bytesPerSample = 2
  const blockAlign = numChannels * bytesPerSample
  const byteRate = sampleRate * blockAlign
  const dataSize = numFrames * blockAlign
  const headerSize = 44
  const totalSize = headerSize + dataSize

  const ab = new ArrayBuffer(totalSize)
  const view = new DataView(ab)

  // RIFF header
  writeString(view, 0, "RIFF")
  view.setUint32(4, totalSize - 8, true)
  writeString(view, 8, "WAVE")
  // fmt subchunk
  writeString(view, 12, "fmt ")
  view.setUint32(16, 16, true) // subchunk size
  view.setUint16(20, 1, true) // PCM
  view.setUint16(22, numChannels, true)
  view.setUint32(24, sampleRate, true)
  view.setUint32(28, byteRate, true)
  view.setUint16(32, blockAlign, true)
  view.setUint16(34, bytesPerSample * 8, true)
  // data subchunk
  writeString(view, 36, "data")
  view.setUint32(40, dataSize, true)

  // Interleave + convert Float32 → Int16
  const channels: Float32Array[] = []
  for (let c = 0; c < numChannels; c++) channels.push(buffer.getChannelData(c))
  let offset = headerSize
  for (let i = 0; i < numFrames; i++) {
    for (let c = 0; c < numChannels; c++) {
      const s = clamp(channels[c]?.[i] ?? 0)
      view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true)
      offset += 2
    }
  }
  return ab
}

function clamp(v: number): number {
  if (v > 1) return 1
  if (v < -1) return -1
  return v
}

function clamp01(v: number): number {
  if (Number.isNaN(v)) return 0
  return Math.max(0, Math.min(1, v))
}

function clampPan(v: number): number {
  if (Number.isNaN(v)) return 0
  return Math.max(-1, Math.min(1, v))
}

function writeString(view: DataView, offset: number, str: string): void {
  for (let i = 0; i < str.length; i++) view.setUint8(offset + i, str.charCodeAt(i))
}
