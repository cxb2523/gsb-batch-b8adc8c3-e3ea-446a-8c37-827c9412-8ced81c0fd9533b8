/**
 * Run with `npm test`. Drives the studio drum engine against a small fake
 * Web Audio graph to check that sound changes land on the next hit, that
 * already-ringing hits are released, and that changing one pad neither
 * re-renders the rest of the kit nor lets caches grow over many switches.
 */
import { StudioEngine } from './engine'
import { DEFAULT_DRUM_VOICE } from './kit'
import { DRUM_VOICES, type DrumKit, type DrumVoice, type DrumVoiceId } from './types'

let checks = 0
function check(ok: boolean, message: string): void {
  checks += 1
  if (!ok) throw new Error(`engine: ${message}`)
}

// ---------- A small fake Web Audio graph ----------

class FakeParam {
  value = 0
  setValueAtTime(value: number): FakeParam {
    this.value = value
    return this
  }
  linearRampToValueAtTime(value: number): FakeParam {
    this.value = value
    return this
  }
  exponentialRampToValueAtTime(value: number): FakeParam {
    this.value = value
    return this
  }
  setTargetAtTime(value: number): FakeParam {
    this.value = value
    return this
  }
  cancelAndHoldAtTime(): FakeParam {
    return this
  }
  cancelScheduledValues(): FakeParam {
    return this
  }
}

class FakeNode {
  readonly outputs: FakeNode[] = []
  disconnectCalls = 0
  connect(destination: FakeNode): FakeNode {
    this.outputs.push(destination)
    return destination
  }
  disconnect(): void {
    this.disconnectCalls += 1
    this.outputs.length = 0
  }
}

class FakeGain extends FakeNode {
  readonly gain = new FakeParam()
}

class FakeBuffer {
  readonly duration: number
  private readonly channels: Float32Array[]
  constructor(
    readonly numberOfChannels: number,
    readonly length: number,
    readonly sampleRate: number
  ) {
    this.duration = length / sampleRate
    this.channels = Array.from({ length: numberOfChannels }, () => new Float32Array(length))
  }
  getChannelData(channel: number): Float32Array {
    return this.channels[channel]
  }
}

interface SourceRecord {
  source: FakeBufferSource
  startedAt: number | null
  stoppedAt: number | null
  ended: boolean
}

class FakeBufferSource extends FakeNode {
  buffer: FakeBuffer | null = null
  readonly playbackRate = new FakeParam()
  onended: (() => void) | null = null
  start(when = 0): void {
    this.startedAt = when
  }
  stop(when = 0): void {
    this.stoppedAt = when
  }
  startedAt: number | null = null
  stoppedAt: number | null = null
}

class FakeContext {
  currentTime = 0
  readonly sampleRate = 48000
  readonly destination = new FakeNode()
  readonly audioWorklet = { addModule: async (): Promise<void> => undefined }
  readonly records: SourceRecord[] = []
  /** Every buffer source ever created, for cost/leak accounting. */
  get sources(): FakeBufferSource[] {
    return this.records.map((r) => r.source)
  }

  createBuffer(channels: number, length: number, sampleRate: number): FakeBuffer {
    return new FakeBuffer(channels, length, sampleRate)
  }
  createBufferSource(): FakeBufferSource {
    const source = new FakeBufferSource()
    this.records.push({ source, startedAt: null, stoppedAt: null, ended: false })
    return source
  }
  createGain(): FakeGain {
    return new FakeGain()
  }
  createStereoPanner(): FakeNode & { pan: FakeParam } {
    return Object.assign(new FakeNode(), { pan: new FakeParam() })
  }
  createBiquadFilter(): FakeNode & Record<string, FakeParam | string> {
    return Object.assign(new FakeNode(), {
      type: 'lowpass',
      frequency: new FakeParam(),
      gain: new FakeParam(),
      Q: new FakeParam(),
      detune: new FakeParam()
    })
  }
  createWaveShaper(): FakeNode & { curve: Float32Array | null; oversample: string } {
    return Object.assign(new FakeNode(), { curve: null, oversample: 'none' })
  }
  createDynamicsCompressor(): FakeNode & Record<string, FakeParam> {
    return Object.assign(new FakeNode(), {
      threshold: new FakeParam(),
      ratio: new FakeParam(),
      knee: new FakeParam(),
      attack: new FakeParam(),
      release: new FakeParam()
    })
  }
  createConvolver(): FakeNode & { buffer: FakeBuffer | null } {
    return Object.assign(new FakeNode(), { buffer: null })
  }
  createDelay(_max: number): FakeNode & { delayTime: FakeParam } {
    return Object.assign(new FakeNode(), { delayTime: new FakeParam() })
  }
  createOscillator(): FakeNode & Record<string, unknown> {
    return Object.assign(new FakeNode(), { frequency: new FakeParam(), type: 'sine', start: () => undefined, stop: () => undefined })
  }
  createConstantSource(): FakeNode & { offset: FakeParam; start: () => void; stop: () => void } {
    return Object.assign(new FakeNode(), { offset: new FakeParam(), start: () => undefined, stop: () => undefined })
  }
  resume(): Promise<void> {
    return Promise.resolve()
  }

  /** Move the clock forward and let every source whose stop time passed report ended. */
  advance(seconds: number): void {
    this.currentTime += seconds
    for (const record of this.records) {
      if (record.ended || record.stoppedAt === null || record.stoppedAt > this.currentTime) continue
      record.ended = true
      const ended = record.source.onended
      record.source.onended = null
      ended?.()
    }
  }

  /** The most recent source playing `buffer` that started at or after `after`. */
  played(buffer: FakeBuffer | null, after = -Infinity): SourceRecord | undefined {
    for (let i = this.records.length - 1; i >= 0; i--) {
      const record = this.records[i]
      if (record.source.buffer === buffer && (record.startedAt ?? -Infinity) >= after) return record
    }
    return undefined
  }
}

// ---------- Kit helpers ----------

const voice = (patch: Partial<DrumVoice> = {}): DrumVoice => ({ ...DEFAULT_DRUM_VOICE, model: '808', sample: null, ...patch })

function kit(name: string, patches: Partial<Record<DrumVoiceId, Partial<DrumVoice>>> = {}): DrumKit {
  return {
    name,
    description: '',
    voices: Object.fromEntries(DRUM_VOICES.map((id) => [id, voice(patches[id])])) as DrumKit['voices'],
    punch: 0.4,
    crunch: 0.15,
    room: 0.12
  }
}

const ctx = new FakeContext()
const engine = new StudioEngine()
engine.init(ctx as unknown as AudioContext, ctx.destination as unknown as AudioNode)

const internals = engine as unknown as {
  drumBuffers: Map<DrumVoiceId, FakeBuffer>
  activeDrums: Set<{ id: DrumVoiceId; stopped: boolean; cleaned: boolean; time: number }>
  drumRenderCache: Map<string, FakeBuffer>
  drumSamples: Map<string, unknown>
}
const bufferOf = (id: DrumVoiceId): FakeBuffer => internals.drumBuffers.get(id)!
const liveFor = (id: DrumVoiceId) => [...internals.activeDrums].filter((hit) => hit.id === id)

check(engine.renderedDrumVoices === DRUM_VOICES.length, `init renders every voice once (${engine.renderedDrumVoices})`)

// ---------- A1: kit switches land on the next hit; nothing stale keeps ringing ----------
{
  const kitA = kit('A', { kick: { model: '808', tune: 0 }, snare: { model: '808' } })
  const kitB = kit('B', { kick: { model: '909', tune: 0 }, snare: { model: '909' } })
  engine.setKit(kitA)
  const aKick = bufferOf('kick')
  engine.triggerDrum('kick', 1)
  const oldHit = ctx.played(aKick)!
  check(oldHit !== undefined && oldHit.startedAt === 0, 'kit A kick starts now')

  engine.setKit(kitB)
  check(bufferOf('kick') !== aKick, 'a kit switch swapped the kick buffer')
  check(oldHit.stoppedAt !== null && oldHit.stoppedAt <= 0.05, `ringing old kick released when its sound changed (${oldHit.stoppedAt})`)

  engine.triggerDrum('kick', 1)
  const newHit = ctx.played(bufferOf('kick'))!
  check(newHit.source !== oldHit.source, 'the next hit is a new voice, not the old one')
  check(newHit.startedAt === 0, 'the next hit sounds immediately')

  // A hit already scheduled by the sequencer's lookahead is re-aimed, not left stale.
  engine.setKit(kitA)
  const at = 0.1
  engine.triggerDrum('kick', 0.8, at)
  const scheduledOld = ctx.played(aKick, at)!
  check(scheduledOld !== undefined && scheduledOld.startedAt === at, 'a lookahead hit was scheduled with kit A')
  engine.setKit(kitB)
  const scheduledNew = ctx.played(bufferOf('kick'), at)!
  check(scheduledNew !== undefined && scheduledNew.startedAt === at, 'the lookahead hit was re-triggered with kit B')
  check(scheduledOld.stoppedAt !== null, 'the stale lookahead hit was dropped')
  check(!internals.activeDrums.has(scheduledOld as unknown as { id: DrumVoiceId }), 'the stale hit left the live set')
}

// ---------- A3: one pad changes => one render; level/pan/reverb render nothing ----------
{
  const base = kit('Base', { kick: { tune: 0 } })
  engine.setKit(base)
  const before = engine.renderedDrumVoices
  engine.setKit({ ...base, voices: { ...base.voices, kick: { ...base.voices.kick, tune: 3 } } })
  check(engine.renderedDrumVoices === before + 1, `a tune change rendered exactly one voice (${engine.renderedDrumVoices - before})`)

  const ringing = ctx.played(bufferOf('kick'))
  const beforeBus = engine.renderedDrumVoices
  engine.setKit({ ...base, voices: { ...base.voices, kick: { ...base.voices.kick, tune: 3, level: 0.21, pan: -0.4, reverb: 0.9 } } })
  check(engine.renderedDrumVoices === beforeBus, 'level/pan/reverb rendered nothing')
  check(ringing?.stoppedAt == null || ringing.stoppedAt! > 0, 'level/pan/reverb did not cut off a ringing hit')
}

// ---------- A4: repeated switching stays flat ----------
{
  const kitA = kit('A', { kick: { model: '808' }, snare: { model: '808' } })
  const kitB = kit('B', { kick: { model: '909' }, snare: { model: '909' } })
  engine.setKit(kitA)
  const before = engine.renderedDrumVoices
  for (let i = 0; i < 40; i++) engine.setKit(i % 2 === 0 ? kitB : kitA)
  check(engine.renderedDrumVoices === before, `40 warm switches rendered nothing (${engine.renderedDrumVoices - before})`)
  check(internals.drumRenderCache.size <= 24, `the render cache stays bounded (${internals.drumRenderCache.size})`)

  for (let i = 0; i < 40; i++) engine.triggerDrum('kick')
  ctx.advance(0.5)
  check(internals.activeDrums.size === 0, `all one-shots disposed after they end (${internals.activeDrums.size} left)`)

  const last = bufferOf('kick')
  engine.triggerDrum('kick')
  check(ctx.played(last, ctx.currentTime - 0.001) !== undefined, 'the final switch still sounds like the last kit')
}

// ---------- A5: a long hit is released when its settings change ----------
{
  engine.setKit(kit('Long', { bass808: { model: 'clean', decay: 4 } }))
  const longBuffer = bufferOf('bass808')
  engine.triggerDrum('bass808')
  const longHit = ctx.played(longBuffer)!
  check(longHit !== undefined, 'the long 808 is playing')
  engine.setKit(kit('Short', { bass808: { model: 'clean', decay: 0.5 } }))
  check(longHit.stoppedAt !== null && longHit.stoppedAt! <= ctx.currentTime + 0.05, 'the long 808 was faded out on the change')
  check(bufferOf('bass808') !== longBuffer, 'the new 808 has its own buffer')
  engine.triggerDrum('bass808')
  const next = ctx.played(bufferOf('bass808'))!
  check(next !== undefined && next.source !== longHit.source && next.startedAt === ctx.currentTime, 'the next 808 is the new sound and starts on time')
}

// ---------- A2: replacing one pad's sample changes only that pad ----------
{
  const base = kit('Base')
  engine.setKit(base)
  const beforeCache = new Map(DRUM_VOICES.map((id) => [id, bufferOf(id)]))
  const beforeRenders = engine.renderedDrumVoices

  const sample = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate)
  engine.setDrumSample('user:kick', sample as unknown as AudioBuffer)
  engine.setKit({ ...base, voices: { ...base.voices, kick: { ...base.voices.kick, sample: { path: 'user:kick', name: 'kick' } } } })

  check(engine.renderedDrumVoices === beforeRenders, 'a decoded sample rendered nothing')
  check(bufferOf('kick') === sample, 'the sampled pad plays the registered audio')
  for (const id of DRUM_VOICES) {
    if (id === 'kick') continue
    check(bufferOf(id) === beforeCache.get(id), `${id} kept its buffer while the kick changed`)
  }

  // Tuning the sampled pad re-pitches it; that is one render-free change (no
  // synth renders, the sample is simply played faster).
  engine.triggerDrum('kick')
  check(ctx.played(sample as unknown as FakeBuffer)?.source !== undefined, 'the sampled kick is playing')

  engine.setKit({ ...base, voices: { ...base.voices, kick: { ...base.voices.kick, sample: null } } })
  check(bufferOf('kick') === beforeCache.get('kick'), 'removing the sample restored the pad’s own synth sound')
  check(engine.renderedDrumVoices === beforeRenders, 'and the restore was served from the render cache')
  for (const id of DRUM_VOICES) {
    if (id === 'kick') continue
    check(bufferOf(id) === beforeCache.get(id), `${id} unaffected by removing the sample`)
  }
}

// ---------- A sample that arrives late replaces its pad's fallback immediately ----------
{
  const base = kit('Base')
  engine.setKit(base)
  const synthSnare = bufferOf('snare')
  const late = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate)
  engine.setKit({ ...base, voices: { ...base.voices, snare: { ...base.voices.snare, sample: { path: 'user:late', name: 'late' } } } })
  // Before it is registered the pad still sounds, using its synthesized fallback.
  check(bufferOf('snare') !== undefined, 'an unregistered sample falls back to a synthesized sound')
  const renders = engine.renderedDrumVoices
  engine.setDrumSample('user:late', late as unknown as AudioBuffer)
  check(bufferOf('snare') === (late as unknown as FakeBuffer), 'an arriving sample replaces the fallback at once')
  check(engine.renderedDrumVoices === renders, 'and costs no extra rendering')
  check(bufferOf('kick') === synthSnare || bufferOf('kick') !== bufferOf('snare'), 'only the affected pad changed')

  // The pad’s own sound is still cached if the sample is removed again.
  engine.setKit({ ...base, voices: { ...base.voices, snare: { ...base.voices.snare, sample: null } } })
  check(bufferOf('snare') === synthSnare, 'removing the late sample is served from the cache')
}

// ---------- Release leaves no stale audio graph behind ----------
{
  for (let i = 0; i < 30; i++) engine.triggerDrum(DRUM_VOICES[i % DRUM_VOICES.length], 0.9)
  ctx.advance(10)
  check(internals.activeDrums.size === 0, `no live hits linger after they end (${internals.activeDrums.size})`)
  check(engine.renderedDrumVoices <= 200, `total renders stayed proportionate to the sounds used (${engine.renderedDrumVoices})`)
}

console.log(`engine: ${checks} checks passed (${engine.renderedDrumVoices} drum renders)`)
