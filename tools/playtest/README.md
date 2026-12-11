# Playtest harness

Plays real online matches in headless Chromium the way a new human would, and reports
camera motion, confusion signals and bugs, with screenshots and a video per match.
Run it daily and before/after every gameplay or camera change.

## Run

Needs Python 3 with `playwright` and its Chromium (`pip install playwright && playwright install chromium`).

```sh
python3 tools/playtest/playtest.py                      # starts `npm run dev` itself, 3 novice matches
python3 tools/playtest/playtest.py --profile active --matches 5
python3 tools/playtest/playtest.py --phone              # 390x844, touch stick and buttons
python3 tools/playtest/playtest.py --url http://localhost:5173   # use a stack that is already running
```

Ports 5173 (Vite) and 8081 (match server) must be free unless you pass `--url`.
Exit code is 1 if any bug was detected. Results go to `out/playtest/<timestamp>/` (gitignored):
`summary.md`, `summary.json`, and per match `match<N>/` with `match.webm`, a screenshot every
10 s (`t010s.png`) and one per bug (`bug_<type>_<t>s.png`).

Before/after a change:

```sh
python3 tools/playtest/playtest.py --out out/before   # on the old code
python3 tools/playtest/playtest.py --out out/after    # on the new code
python3 tools/playtest/playtest.py --compare out/before/*/summary.json out/after/*/summary.json
```

Use the same `--profile`, `--phone` and `--seed` for both runs, on the same machine.

## Profiles

| Profile | Does |
|---|---|
| `idle` | Presses nothing. |
| `novice` | After 1-3 s, walks toward the nearest living fighter (A/D), mashes attack (F), sometimes jumps (Space). Reacts to what it saw 0.25-0.6 s ago. |
| `active` | As novice with faster reactions, plus special (G) and shield (Shift). |

On `--phone` the same decisions drive the on-screen stick and buttons with real PointerEvents.
Each match uses a fresh browser context, so every match is a first-time visitor.

## What is measured

- **Camera** (from `window.__debugRenderer.lastCamera`, the camera actually drawn): pan speed in screen px/s and
  zoom change `|d ln scale|/s` (mean, p95, max over whole seconds), jerks (frames whose pan exceeds
  1000 px/s), where the local fighter sits on screen and the % of time it is within 10% of an edge or off-screen,
  frame time p50/p95 (requestAnimationFrame interval).
- **Confusion**: time to first input, time to first hit landed by the local player, damage taken and deaths
  before that first hit, deaths per match, whether the next match started on its own after this one ended.
- **Bugs**: console/page errors, NaN positions, a fighter outside the blast zone for over 2 s without being
  eliminated, local fighter stuck (no movement for 5 s while a move key was held), falling through a solid
  platform after standing on it, a full-screen panel covering play, blank canvas (screenshot with at most 2
  distinct colours), websocket closing during play.

Fighter positions come from `window.__debugMatchState()` (see `NetMatch.qaState` in
`packages/app/src/net-match.ts`), a read-only QA hook next to `__debugRenderer`.

## Limits

- Without a GPU, software WebGL renders a 1280x720 match at only a few frames per second, so camera numbers
  are coarse (the summary warns when frame p50 > 100 ms). Only compare runs from the same machine.
- A "hit landed" is inferred: another fighter's percent rose, its `lastAttacker` is the local slot, and the
  local player pressed attack in the previous 1.5 s. Ring damage to a fighter you hit earlier can look like a hit.
- Opponents are the server's bots; the harness is the only human in the lobby.
