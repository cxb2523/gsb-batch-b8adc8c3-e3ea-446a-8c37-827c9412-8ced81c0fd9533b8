// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { createSeslen, ContextNotReadyError, SeslenError } from "../src/index.ts"

/* ------------------------------------------------------------------ fakes */

interface Param {
  value: number
  setValueAtTime: ReturnType<typeof vi.fn>
  linearRampToValueAtTime: ReturnType<typeof vi.fn>
  exponentialRampToValueAtTime: ReturnType<typeof vi.fn>
  cancelScheduledValues: ReturnType<typeof vi.fn>
}

interface Node {
  connect: ReturnType<typeof vi.fn>
  disconnect: ReturnType<typeof vi.fn>
}

function param(initial = 1): Param {
  return {
    value: initial,
    setValueAtTime: vi.fn(),
    linearRampToValueAtTime: vi.fn(),
    exponentialRampToValueAtTime: vi.fn(),
    cancelScheduledValues: vi.fn(),
  }
}

function node(): Node {
  const n: Node = {
    connect: vi.fn(() => n),
    disconnect: vi.fn(),
  }
  return n
}

function gainNode(): Node & { gain: Param } {
  return Object.assign(node(), { gain: param(1) })
}

function sourceNode(): Node & {
  buffer: unknown
  loop: boolean
  loopStart: number
  loopEnd: number
  playbackRate: Param
  detune: Param
  onended: (() => void) | null
  start: ReturnType<typeof vi.fn>
  stop: ReturnType<typeof vi.fn>
} {
  return Object.assign(node(), {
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

function analyserNode() {
  return Object.assign(node(), {
    fftSize: 2048,
    frequencyBinCount: 1024,
    smoothingTimeConstant: 0.8,
    minDecibels: -100,
    maxDecibels: -30,
    getByteTimeDomainData: vi.fn(),
    getByteFrequencyData: vi.fn(),
    getFloatTimeDomainData: vi.fn(),
    getFloatFrequencyData: vi.fn(),
  })
}

function buffer(duration = 0.2): AudioBuffer {
  const length = Math.floor(duration * 44100)
  return {
    duration,
    length,
    numberOfChannels: 1,
    sampleRate: 44100,
    getChannelData: () => new Float32Array(length),
  } as unknown as AudioBuffer
}

class FakeAudioContext {
  state: "suspended" | "running" | "closed" = "running"
  readonly destination = node()
  currentTime = 0
  sampleRate = 44100
  readonly baseLatency = 0
  readonly outputLatency = 0
  resume = vi.fn(async () => {
    this.state = "running"
  })
  suspend = vi.fn(async () => {
    this.state = "suspended"
  })
  close = vi.fn(async () => {
    this.state = "closed"
  })
  decodeAudioData = vi.fn(async () => buffer())
  createBuffer = vi.fn((ch: number, len: number, sr: number) =>
    Object.assign(buffer(len / sr), { numberOfChannels: ch, sampleRate: sr }),
  )
  createBufferSource = vi.fn(sourceNode)
  createGain = vi.fn(gainNode)
  createStereoPanner = vi.fn(() => Object.assign(node(), { pan: param(0) }))
  createOscillator = vi.fn(() =>
    Object.assign(node(), {
      type: "sine",
      frequency: param(440),
      detune: param(0),
      onended: null,
      start: vi.fn(),
      stop: vi.fn(),
    }),
  )
  createBiquadFilter = vi.fn(() =>
    Object.assign(node(), { type: "lowpass", frequency: param(1000), Q: param(1), gain: param(0) }),
  )
  createAnalyser = vi.fn(analyserNode)
}

interface OfflineCapture {
  destination: Node
  owned: Node[]
  startRendering: ReturnType<typeof vi.fn>
}

const offlineCaptures: OfflineCapture[] = []
let offlineCreateCount = 0
let failRender = false

class FakeOfflineAudioContext {
  readonly destination = node()
  readonly currentTime = 0
  readonly sampleRate: number
  readonly length: number
  readonly capture: OfflineCapture

  constructor(_channels: number, length: number, sampleRate: number) {
    this.sampleRate = sampleRate
    this.length = length
    this.capture = {
      destination: this.destination,
      owned: [],
      startRendering: vi.fn(async () => {
        if (failRender) throw new Error("render engine unavailable")
        return buffer(length / sampleRate)
      }),
    }
    offlineCreateCount++
    offlineCaptures.push(this.capture)
  }

  createBufferSource(): ReturnType<typeof sourceNode> {
    const src = sourceNode()
    this.capture.owned.push(src)
    return src
  }

  createGain(): ReturnType<typeof gainNode> {
    const g = gainNode()
    this.capture.owned.push(g)
    return g
  }

  createStereoPanner(): Node & { pan: Param } {
    const p = Object.assign(node(), { pan: param(0) })
    this.capture.owned.push(p)
    return p
  }

  createOscillator(): unknown {
    return Object.assign(node(), {
      type: "sine",
      frequency: param(440),
      detune: param(0),
      start: vi.fn(),
      stop: vi.fn(),
      onended: null,
    })
  }

  createBiquadFilter(): unknown {
    return Object.assign(node(), { type: "lowpass", frequency: param(), Q: param(), gain: param() })
  }

  createDelay(): unknown {
    return Object.assign(node(), { delayTime: param() })
  }

  async decodeAudioData(): Promise<AudioBuffer> {
    return buffer()
  }

  startRendering(): Promise<AudioBuffer> {
    return (this.capture.startRendering as () => Promise<AudioBuffer>)()
  }
}

beforeEach(() => {
  offlineCaptures.length = 0
  offlineCreateCount = 0
  failRender = false
  ;(globalThis as { AudioContext?: unknown }).AudioContext = FakeAudioContext
  ;(globalThis as { OfflineAudioContext?: unknown }).OfflineAudioContext = FakeOfflineAudioContext
  ;(globalThis as { fetch?: unknown }).fetch = vi.fn(async () => ({
    ok: true,
    arrayBuffer: async () => new ArrayBuffer(8),
  }))
  ;(globalThis as { Blob?: unknown }).Blob = class FakeBlob {
    constructor(
      readonly parts: ArrayBuffer[],
      readonly opts?: { type?: string },
    ) {}
  }
})

afterEach(() => {
  delete (globalThis as { AudioContext?: unknown }).AudioContext
  delete (globalThis as { OfflineAudioContext?: unknown }).OfflineAudioContext
  delete (globalThis as { fetch?: unknown }).fetch
  delete (globalThis as { Blob?: unknown }).Blob
})

/* ------------------------------------------------------------------- tests */

describe("ses.render() isolation", () => {
  it("does not stop a live loop or change master/bus state", async () => {
    const ses = createSeslen({
      sources: { tick: "/tick.mp3" },
      volume: 0.6,
      buses: { ui: { volume: 0.3 } },
    })
    const live = await ses.play("tick", { loop: true })
    expect(live).not.toBeNull()
    const ui = ses.bus("ui")
    ui.setVolume(0.45)
    ui.mute()

    await ses.render("tick", { gain: 0.9, pan: 0.4 })

    // Live handle was never stopped.
    expect(live!.done).toBe(false)
    // Master volume + mute intact.
    expect(ses.getVolume()).toBe(0.6)
    expect(ses.isMuted()).toBe(false)
    // Bus volume + mute intact.
    expect(ui.getVolume()).toBe(0.45)
    expect(ui.isMuted()).toBe(true)
  })

  it("keeps the live mixer independent while a render is in flight", async () => {
    const ses = createSeslen({ sources: { tick: "/tick.mp3" }, volume: 0.5 })
    const live = await ses.play("tick", { loop: true })

    // Make the next render block inside startRendering so we can flip live
    // state while it is genuinely in flight.
    let release!: () => void
    const gate = new Promise<void>((r) => (release = r))
    const original = FakeOfflineAudioContext.prototype.startRendering
    FakeOfflineAudioContext.prototype.startRendering = async function (this: {
      capture: OfflineCapture
    }) {
      await gate
      return original.call(this)
    }
    try {
      const pending = ses.render("tick", { gain: 0.2 })
      // Let render reach startRendering, then mutate live state.
      await Promise.resolve()
      ses.setVolume(0.9)
      ses.mute()
      release()
      await pending
    } finally {
      FakeOfflineAudioContext.prototype.startRendering = original
    }

    // Live state reflects the changes made during the render, and the loop
    // we started is still alive.
    expect(ses.getVolume()).toBe(0.9)
    expect(ses.isMuted()).toBe(true)
    expect(live!.done).toBe(false)
  })

  it("uses the parameters passed to this call, not a previous one", async () => {
    const ses = createSeslen({ sources: { tick: "/tick.mp3" } })
    await ses.render("tick", { gain: 0.2 })
    const first = offlineCaptures.at(-1)!
    const firstGain = first.owned.find((n) => "gain" in n) as { gain: Param } | undefined
    expect((firstGain?.gain as Param).value).toBeCloseTo(0.2)

    await ses.render("tick", { gain: 0.9 })
    const second = offlineCaptures.at(-1)!
    const secondGain = second.owned.find((n) => "gain" in n) as { gain: Param } | undefined
    expect((secondGain?.gain as Param).value).toBeCloseTo(0.9)
  })

  it("releases every offline node after each render", async () => {
    const ses = createSeslen({ sources: { tick: "/tick.mp3" } })
    for (let i = 0; i < 30; i++) await ses.render("tick", { pan: i % 2 ? 0.5 : 0 })
    expect(offlineCreateCount).toBe(30)
    for (const cap of offlineCaptures) {
      for (const owned of cap.owned) expect(owned.disconnect).toHaveBeenCalled()
    }
  })

  it("reports an unknown sound and leaves playback usable", async () => {
    const ses = createSeslen<string>({ sources: { tick: "/tick.mp3" } })
    const live = await ses.play("tick", { loop: true })
    await expect(ses.render("missing")).rejects.toBeInstanceOf(SeslenError)
    expect(live!.done).toBe(false)
    // A subsequent valid render still works.
    await expect(ses.render("tick")).resolves.toBeInstanceOf(Blob)
  })

  it("reports a missing OfflineAudioContext per call without breaking playback", async () => {
    const ses = createSeslen({ sources: { tick: "/tick.mp3" } })
    const live = await ses.play("tick", { loop: true })
    delete (globalThis as { OfflineAudioContext?: unknown }).OfflineAudioContext
    await expect(ses.render("tick")).rejects.toBeInstanceOf(ContextNotReadyError)
    expect(live!.done).toBe(false)
    // Restore and confirm a later export succeeds.
    ;(globalThis as { OfflineAudioContext?: unknown }).OfflineAudioContext = FakeOfflineAudioContext
    await expect(ses.render("tick")).resolves.toBeInstanceOf(Blob)
  })

  it("reports a render failure and keeps later exports working", async () => {
    const ses = createSeslen({ sources: { tick: "/tick.mp3" } })
    await ses.play("tick", { loop: true })
    failRender = true
    await expect(ses.render("tick")).rejects.toBeInstanceOf(SeslenError)
    failRender = false
    await expect(ses.render("tick")).resolves.toBeInstanceOf(Blob)
  })

  it("does not touch master/bus gain nodes during rendering", async () => {
    const ses = createSeslen({ sources: { tick: "/tick.mp3" }, volume: 0.7 })
    await ses.play("tick", { loop: true })
    const ui = ses.bus("ui")
    ui.setVolume(0.4)
    const masterBefore = ses.getVolume()
    await ses.render("tick", { gain: 0.1, pan: -1 })
    expect(ses.getVolume()).toBe(masterBefore)
    expect(ui.getVolume()).toBe(0.4)
    expect(ui.isMuted()).toBe(false)
  })
})
