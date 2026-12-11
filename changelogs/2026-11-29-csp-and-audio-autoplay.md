# 2026-11-29 — Cloudflare Analytics CSP & AudioContext Autoplay Warning Cleanup

## 1. Context

Opening `cordon.chaxus.com` in Chrome showed two console issues during initial boot:

1. A red CSP violation error blocking Cloudflare Pages' injected Web Analytics beacon (`https://static.cloudflareinsights.com/beacon.min.js`) because `public/_headers` restricted `script-src` and `connect-src` to `'self'`.
2. Six yellow browser warnings (`The AudioContext was not allowed to start. It must be resumed (or created) after a user gesture on the page.`) caused by eagerly constructing `new AudioContext()` and calling `.start()` on ambient loop sources (`rain`, `rain_interior`, `wind`, `sea`) before any user gesture.

## 2. Thinking and Evaluation

- **CSP**: Allowing `https://static.cloudflareinsights.com` in `script-src` and `https://cloudflareinsights.com` in `connect-src` eliminates the console error while keeping Cloudflare Web Analytics functional and preserving strict `'self'` defaults for everything else.
- **AudioContext autoplay**: Deferring `new AudioContext()` until the first user gesture when `navigator.userActivation.hasBeenActive` is false—and guarding `playLoop()` so `AudioBufferSourceNode.start()` never runs while `audioCtx.state !== 'running'`—eliminates all six startup warnings and slightly reduces initial boot work without changing runtime audio behavior once the player interacts.

## 3. Approach

- **`public/_headers`**: Added `https://static.cloudflareinsights.com` to `script-src` and `https://cloudflareinsights.com` to `connect-src`.
- **`src/engine/systems/audio.ts`**:
  - Updated `createAudio()` to return a lightweight gesture-activated wrapper when `navigator.userActivation?.hasBeenActive` is false, caching any early `setVolume` / `setVoice` / `setPaused` / `setIntensity` / `setInterior` / `setStepGain` calls and instantiating + resuming `createAudioRuntime()` synchronously inside the first `pointerdown` / `keydown` / `touchend` / `mousedown` gesture.
  - Added `pendingLoopStarts` / `flushPendingLoops()` in `createAudioRuntime()` so `playLoop()` defers `AudioBufferSourceNode.start()` while `!isRunning()` and flushes seamlessly on `updateListener()` once the context is running.
- **`src/engine/systems/audio.test.ts`**: Added a unit test verifying loop sources do not call `start()` while `AudioContext` is suspended and flush cleanly once running.

## 4. Verification

- `pnpm typecheck`: **PASS**
- `pnpm lint` (`oxlint --deny-warnings`): **PASS** (0 warnings, 0 errors)
- `pnpm vitest run src/engine/systems/audio.test.ts`: **5 / 5 tests passed**
- `pnpm build`: **PASS**
