import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { ContextNotReadyError, SeslenError } from "../src/errors.ts"
import { renderToWav } from "../src/_render.ts"
import type { PlayOptions } from "../src/_types.ts"

/* ------------------------------------------------------------------ fakes */

interface FakeParam {
  value: number
  setValueAtTime: ReturnType<typeof vi.fn>
  linearRampToValueAtTime: ReturnType<typeof vi.fn>
  exponentialRampToValueAtTime: ReturnType<typeof vi.fn>
  cancelScheduledValues: ReturnType<typeof vi.fn>
}

interface FakeNode {
  connect: ReturnType<typeof vi.fn>
  disconnect: ReturnType<typeof vi.fn>
}

function param(initial = 0): FakeParam {
  return {
    value: initial,
    setValueAtTime: vi.fn(),
    linearRampToValueAtTime: vi.fn(),
    exponentialRampToValueAtTime: vi.fn(),
    cancelScheduledValues: vi.fn(),
  }
}

function makeNode(): FakeNode {
  const node: FakeNode = {
    connect: vi.fn(() => node),
    disconnect: vi.fn(),
  }
  return node
}

interface FakeSource extends FakeNode {
  buffer: unknown
  loop: boolean
  loopStart: number
  loopEnd: number
  playbackRate: FakeParam
  detune: FakeParam
  onended: (() => void) | null
  start: ReturnType<typeof vi.fn>
  stop: ReturnType<typeof vi.fn>
}

function makeSource(): FakeSource {
  return Object.assign(makeNode(), {
    buffer: null,
    loop: false,
    loopStart: 0,
    loopEnd: 0,
    playbackRate: param(1),
    detune: param(0),
    onended: null,
    start: vi.fn(),
    stop: vi.fn(),
  })
}

interface FakeGain extends FakeNode {
  gain: FakeParam
}

function makeGain(): FakeGain {
  return Object.assign(makeNode(), { gain: param(1) })
}

interface FakePanner extends FakeNode {
  pan: FakeParam
}

function makePanner(): FakePanner {
  return Object.assign(makeNode(), { pan: param(0) })
}

function makeBuffer(duration = 0.25): AudioBuffer {
  return {
    duration,
    length: Math.floor(duration * 44100),
    numberOfChannels: 1,
    sampleRate: 44100,
    getChannelData: () => new Float32Array(Math.floor(duration * 44100)),
  } as unknown as AudioBuffer
}

interface OfflineRecord {
  sampleRate: number
  channels: number
  length: number
  destination: FakeNode
  nodes: FakeNode[]
  sources: FakeSource[]
  gains: FakeGain[]
  panners: FakePanner[]
  startRendering: ReturnType<typeof vi.fn>
}

let created: OfflineRecord[] = []
let renderResult: AudioBuffer = makeBuffer()
let renderError: Error | null = null

class FakeOfflineAudioContext {
  readonly destination = makeNode()
  readonly currentTime = 0
  readonly sampleRate: number
  readonly length: number
  readonly record: OfflineRecord

  constructor(channels: number, length: number, sampleRate: number) {
    this.sampleRate = sampleRate
    this.length = length
    this.record = {
      sampleRate,
      channels,
      length,
      destination: this.destination,
      nodes: [this.destination],
      sources: [],
      gains: [],
      panners: [],
      startRendering: vi.fn(async () => {
        if (renderError) throw renderError
        return renderResult
      }),
    }
    created.push(this.record)
  }

  createBufferSource(): FakeSource {
    const src = makeSource()
    this.record.sources.push(src)
    this.record.nodes.push(src)
    return src
  }

  createGain(): FakeGain {
    const gain = makeGain()
    this.record.gains.push(gain)
    this.record.nodes.push(gain)
    return gain
  }

  createStereoPanner(): FakePanner {
    const panner = makePanner()
    this.record.panners.push(panner)
    this.record.nodes.push(panner)
    return panner
  }

  createBuffer(channels: number, length: number, sampleRate: number): AudioBuffer {
    return { ...makeBuffer(), numberOfChannels: channels, length, sampleRate } as AudioBuffer
  }

  createOscillator(): unknown {
    return Object.assign(makeNode(), {
      type: "sine",
      frequency: param(),
      detune: param(),
      start: vi.fn(),
      stop: vi.fn(),
      onended: null,
    })
  }

  createBiquadFilter(): unknown {
    return Object.assign(makeNode(), {
      type: "lowpass",
      frequency: param(),
      Q: param(),
      gain: param(),
    })
  }

  createDelay(): unknown {
    return Object.assign(makeNode(), { delayTime: param() })
  }

  createConvolver(): unknown {
    return Object.assign(makeNode(), { buffer: null, normalize: true })
  }

  createDynamicsCompressor(): unknown {
    return Object.assign(makeNode(), {
      threshold: param(),
      knee: param(),
      ratio: param(),
      attack: param(),
      release: param(),
    })
  }

  createAnalyser(): unknown {
    return makeNode()
  }

  async decodeAudioData(): Promise<AudioBuffer> {
    return makeBuffer()
  }

  startRendering(): Promise<AudioBuffer> {
    return (this.record.startRendering as () => Promise<AudioBuffer>)()
  }
}

beforeEach(() => {
  created = []
  renderResult = makeBuffer()
  renderError = null
  ;(globalThis as { OfflineAudioContext?: unknown }).OfflineAudioContext = FakeOfflineAudioContext
  ;(globalThis as { Blob?: unknown }).Blob = class FakeBlob {
    constructor(
      readonly parts: ArrayBuffer[],
      readonly opts?: { type?: string },
    ) {}
    get size(): number {
      return this.parts.reduce((n, p) => n + p.byteLength, 0)
    }
    get type(): string {
      return this.opts?.type ?? ""
    }
  }
})

afterEach(() => {
  delete (globalThis as { OfflineAudioContext?: unknown }).OfflineAudioContext
  delete (globalThis as { Blob?: unknown }).Blob
})

function latest(): OfflineRecord {
  const rec = created.at(-1)
  if (!rec) throw new Error("no OfflineAudioContext created")
  return rec
}

/* ------------------------------------------------------------------- tests */

describe("renderToWav", () => {
  it("throws ContextNotReadyError when OfflineAudioContext is missing", async () => {
    delete (globalThis as { OfflineAudioContext?: unknown }).OfflineAudioContext
    await expect(renderToWav(makeBuffer(), async () => makeBuffer())).rejects.toBeInstanceOf(
      ContextNotReadyError,
    )
  })

  it("applies gain / rate / detune / pan to a decoded buffer", async () => {
    await renderToWav(makeBuffer(), async () => makeBuffer(), {
      gain: 0.42,
      rate: 1.5,
      detune: 120,
      pan: -0.5,
    })
    const rec = latest()
    const src = rec.sources[0]!
    const gain = rec.gains[0]!
    expect(src.playbackRate.value).toBe(1.5)
    expect(src.detune.value).toBe(120)
    expect(gain.gain.value).toBeCloseTo(0.42)
    // Pan requested → a panner is created and wired before destination.
    expect(rec.panners).toHaveLength(1)
    expect(rec.panners[0]!.pan.value).toBeCloseTo(-0.5)
    expect(rec.panners[0]!.connect).toHaveBeenCalledWith(rec.destination)
  })

  it("omits the panner when pan is 0", async () => {
    await renderToWav(makeBuffer(), async () => makeBuffer(), { pan: 0 })
    expect(latest().panners).toHaveLength(0)
  })

  it("honours loop and sprite slice on buffer sources", async () => {
    await renderToWav(makeBuffer(), async () => makeBuffer(), {
      loop: true,
      sprite: [0.1, 0.2],
    })
    const src = latest().sources[0]!
    expect(src.loop).toBe(true)
    // A looping sprite selects a loop region instead of a fixed start slice.
    expect(src.loopStart).toBeCloseTo(0.1)
    expect(src.loopEnd).toBeCloseTo(0.3)
    expect(src.start).toHaveBeenCalledWith(0, 0.1)
  })

  it("passes a non-looping sprite through start(offset, duration)", async () => {
    await renderToWav(makeBuffer(), async () => makeBuffer(), { sprite: [0.05, 0.1] })
    const src = latest().sources[0]!
    expect(src.start).toHaveBeenCalledWith(0, 0.05, 0.1)
  })

  it("routes synthesised factories through the panner but lets them apply gain", async () => {
    const factory = vi.fn((_ctx, destination, _opts) => ({
      stop: vi.fn(),
      get done() {
        return true
      },
      get duration() {
        return null
      },
      onEnded: vi.fn(),
    }))
    await renderToWav(factory, async () => makeBuffer(), { pan: 0.25, gain: 0.7 })
    const rec = latest()
    expect(factory).toHaveBeenCalledTimes(1)
    // Receives the panner as its destination so pan is honoured.
    expect(factory.mock.calls[0]![1]).toBe(rec.panners[0])
  })

  it("snapshots options before an async load so later mutation cannot leak", async () => {
    let release!: () => void
    const gate = new Promise<void>((r) => (release = r))
    const opts: PlayOptions & { durationSeconds?: number } = { gain: 0.2, rate: 1 }

    const pending = renderToWav(
      "/sfx.wav",
      async () => {
        await gate
        return makeBuffer()
      },
      opts,
    )
    // Mutate the caller's object while the load is in flight.
    opts.gain = 0.95
    opts.rate = 3
    release()
    await pending

    const src = latest().sources[0]!
    expect(src.playbackRate.value).toBe(1)
    expect(latest().gains[0]!.gain.value).toBeCloseTo(0.2)
  })

  it("releases every node it created after a successful render", async () => {
    await renderToWav(makeBuffer(), async () => makeBuffer(), { pan: 0.4 })
    const rec = latest()
    // Every node except the offline destination is owned by the call.
    for (const node of rec.nodes) {
      if (node === rec.destination) continue
      expect(node.disconnect).toHaveBeenCalled()
    }
  })

  it("releases nodes and reports a failure when startRendering rejects", async () => {
    renderError = new Error("engine exploded")
    await expect(
      renderToWav(makeBuffer(), async () => makeBuffer(), { gain: 0.5 }),
    ).rejects.toBeInstanceOf(SeslenError)
    const rec = latest()
    for (const node of rec.nodes) {
      if (node === rec.destination) continue
      expect(node.disconnect).toHaveBeenCalled()
    }
  })

  it("does not leak nodes across many consecutive renders", async () => {
    for (let i = 0; i < 40; i++) {
      await renderToWav(makeBuffer(), async () => makeBuffer(), { pan: i % 2 ? 0.3 : 0 })
    }
    expect(created).toHaveLength(40)
    for (const rec of created) {
      for (const node of rec.nodes) {
        if (node === rec.destination) continue
        expect(node.disconnect).toHaveBeenCalled()
      }
    }
  })
})
