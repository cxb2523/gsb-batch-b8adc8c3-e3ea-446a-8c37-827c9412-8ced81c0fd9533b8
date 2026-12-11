import { create } from "zustand"
import { createSeslen, type PlayHandle, type PlayOptions } from "seslen"
import { presets, presetEntries } from "seslen/presets"

export interface LogEntry {
  ts: string
  line: string
  payload?: unknown
}

type CtxState = "idle" | "running" | "suspended" | "closed"

// Cast to a wider name set so user-provided ids work alongside built-ins.
const ses = createSeslen<string>({ sources: presets, volume: 0.8 })

/** Live loops. Buffer/URL sources expose native loop via `{ loop: true }`,
 *  but synthesised factory presets are tail-stopped one-shots — we have
 *  to retrigger them on an interval roughly as long as their recipe. */
interface Loop {
  handle?: PlayHandle
  intervalId?: ReturnType<typeof setInterval>
}
const loopHandles = new Map<string, Loop>()

interface SeslenState {
  callOpts: PlayOptions
  masterVolume: number
  muted: boolean
  state: CtxState
  log: LogEntry[]
  /** Bumped whenever a loop start/stop happens — drives re-renders. */
  loopVersion: number

  setCallOpt: <K extends keyof PlayOptions>(key: K, value: PlayOptions[K]) => void
  setMasterVolume: (v: number) => void
  setMuted: (v: boolean) => void

  play: (id: string, opts?: PlayOptions) => Promise<PlayHandle | null>
  playPattern: (steps: { at?: number; id: string; options?: PlayOptions }[]) => Promise<PlayHandle>
  startLoop: (id: string) => Promise<void>
  isLooping: (id: string) => boolean
  /** Render `id` to a WAV file and download it. Resolves with the filename on
   *  success and rejects with a descriptive error otherwise. Exporting is
   *  isolated from live playback — it never stops loops or touches the
   *  master / bus mixer state. */
  exportWav: (id: string, opts?: PlayOptions) => Promise<string>
  stopAll: () => void
}

function pushLog(
  get: () => SeslenState,
  set: (p: Partial<SeslenState>) => void,
  line: string,
  payload?: unknown,
): void {
  const ts = new Date().toLocaleTimeString()
  const next = [{ ts, line, payload }, ...get().log].slice(0, 80)
  set({ log: next })
}

/** Save a rendered WAV blob to disk via a temporary object URL. The URL is
 *  revoked shortly after the click so it never lingers — dozens of
 *  back-to-back exports must not accumulate object URLs — but late enough
 *  that the browser has finished reading the blob. */
function triggerDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob)
  try {
    const a = document.createElement("a")
    a.href = url
    a.download = filename
    a.rel = "noopener"
    a.style.display = "none"
    document.body.append(a)
    a.click()
    a.remove()
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 1500)
  }
}

export const useSeslen = create<SeslenState>((set, get) => {
  // Wire context state events back into the store.
  ses.on("statechange", (e) => {
    set({ state: e.state })
  })

  return {
    callOpts: { gain: 1, rate: 1, detune: 0 },
    masterVolume: ses.getVolume(),
    muted: ses.isMuted(),
    state: ses.state(),
    log: [],
    loopVersion: 0,

    setCallOpt: (key, value) => {
      set({ callOpts: { ...get().callOpts, [key]: value } })
    },
    setMasterVolume: (v) => {
      ses.setVolume(v)
      set({ masterVolume: ses.getVolume() })
    },
    setMuted: (v) => {
      if (v) ses.mute()
      else ses.unmute()
      set({ muted: ses.isMuted() })
    },

    play: async (id, opts) => {
      const handle = await ses.play(id, opts ?? { ...get().callOpts })
      pushLog(get, set, `play("${id}")`, opts ?? get().callOpts)
      return handle
    },
    playPattern: async (steps) => {
      pushLog(get, set, `playPattern()`, { steps: steps.length })
      return ses.playPattern(steps)
    },
    startLoop: async (id) => {
      const existing = loopHandles.get(id)
      if (existing) {
        existing.handle?.stop()
        if (existing.intervalId) clearInterval(existing.intervalId)
        loopHandles.delete(id)
        pushLog(get, set, `loop stop "${id}"`)
        set({ loopVersion: get().loopVersion + 1 })
        return
      }
      const opts = { ...get().callOpts }
      const source = presets[id as keyof typeof presets]
      const isFactory = typeof source === "function"
      if (isFactory) {
        // Synth presets: retrigger on an interval. Use durationMs from
        // metadata so the loop's tempo matches the recipe.
        const dur = presetEntries[id]?.durationMs ?? 250
        const period = Math.max(60, dur)
        const fire = (): void => {
          void ses.play(id, opts)
        }
        fire()
        const intervalId = setInterval(fire, period)
        loopHandles.set(id, { intervalId })
      } else {
        // Buffer/URL: native loop.
        const handle = await ses.play(id, { ...opts, loop: true })
        if (!handle) return
        loopHandles.set(id, { handle })
      }
      pushLog(get, set, `loop start "${id}"`)
      set({ loopVersion: get().loopVersion + 1 })
    },
    isLooping: (id) => loopHandles.has(id),

    async exportWav(id, opts) {
      // Snapshot the call options so a later slider change cannot leak into
      // this export. Rendering itself is isolated from live playback: the
      // live mixer (master + buses) is never read or written, and no live
      // handle is stopped.
      const durationMs = presetEntries[id]?.durationMs ?? 0
      const durationSeconds = Math.max(0.25, Math.min(8, (durationMs || 600) / 1000 + 0.15))
      const blob = await ses.render(id, {
        ...opts,
        durationSeconds,
      })
      if (!(blob instanceof Blob)) {
        throw new Error(`seslen: render("${id}") did not return a Blob`)
      }
      const filename = `${id}.wav`
      triggerDownload(blob, filename)
      pushLog(get, set, `export "${id}" → ${filename}`, opts ?? {})
      return filename
    },

    stopAll: () => {
      ses.stopAll()
      for (const [, l] of loopHandles) {
        l.handle?.stop()
        if (l.intervalId) clearInterval(l.intervalId)
      }
      loopHandles.clear()
      pushLog(get, set, "stopAll()")
      set({ loopVersion: get().loopVersion + 1 })
    },
  }
})
