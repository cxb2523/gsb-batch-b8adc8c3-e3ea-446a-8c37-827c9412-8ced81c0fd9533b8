# Startup & caching tests

Dependency-free Node tests (no npm install, no submodules). They load the
real `src/run.js` and `serviceWorker.js` inside `vm` contexts backed by
minimal DOM / Service-Worker / Cache mocks, so the startup state machine and
the cache lifecycle are exercised end to end without a browser.

## Run

```sh
node tests/run.test.js   # splash state machine: boot, retry, idempotency, timers
node tests/sw.test.js    # service worker: versioned caches, offline, cap, pruning
```

## What is covered

### `sw.test.js` (service worker)
- install precaches every startup asset and still succeeds when one URL fails
- activate deletes the legacy unversioned `daw` cache and any other-version cache
- a `VERSION` mismatch wipes every `gridsound-*` cache and rebuilds the
  precache for the page's own version (old cache can never serve a new page)
- static assets are cache-first (a warm start makes zero network requests)
- a cache miss falls back to the network and warms the runtime cache
- an old-version cache entry is never served to a new version
- navigation requests are network-first and fall back offline
- the runtime cache is hard-capped (oldest entries evicted, no unbounded growth)
- non-GET and cross-origin requests are left untouched

### `run.test.js` (startup flow)
- successful boot resumes the audio context once, loads every asset and
  mounts exactly one workspace
- rapid repeated clicks run a single boot (no double audio init / mount)
- clicks after completion are ignored
- audio/script failure produces a retryable error instead of a stuck splash;
  retrying succeeds and never re-fetches already-loaded assets
- a script load timeout surfaces an error rather than hanging forever
- offline vs online failure messages differ; `online`/`offline` listeners are
  registered once and only act in the error state
- settled boots leave no guard timers pending; a new service-worker controller
  reloads the page exactly once (no reload loop)
