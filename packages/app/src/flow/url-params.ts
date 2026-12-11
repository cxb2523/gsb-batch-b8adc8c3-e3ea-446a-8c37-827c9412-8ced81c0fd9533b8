import { type MatchSettings } from '@bash-fighter/sim';
import { isKnownArenaId } from '@bash-fighter/content';

// Every query-string switch the app reads, as plain functions of the
// search string. Callers pass `location.search` at the moment they need
// the value, never a cached copy: hosting a private lobby rewrites the
// address bar (?join=CODE) just before the online match reads it.

// Opt-in QA hint: ?qa=1 marks this session's hello.profile.qa so the
// private stats report (scripts/stats-report.mjs) can break out our own
// testing traffic from real players. Self-declared only -- see
// docs/MEASUREMENT.md; nobody, including us, is forced to set it, and a
// real player could set it too, so the report never treats it as proof.
export function isQaSession(search: string): boolean {
  return new URLSearchParams(search).get('qa') === '1';
}

// Dev-only stage pin: ?arena=<id> asks the server to pin the next
// match's stage instead of the seeded pick (issue #19 -- see
// HelloMessage.arena / MATCH_ARENA_OVERRIDE). NetMatch only ever puts
// this on the hello from a dev build (import.meta.env.DEV gate there),
// and a server that did not opt in via MATCH_ARENA_OVERRIDE=1 ignores
// it -- so a production build never sends it AND a production server
// never honours it. Unknown ids are simply ignored server-side.
export function requestedArenaId(search: string): string | undefined {
  return new URLSearchParams(search).get('arena') ?? undefined;
}

export function serverUrl(loc: Pick<Location, 'search' | 'protocol' | 'host'>): string {
  const params = new URLSearchParams(loc.search);
  if (params.get('server')) return params.get('server') as string;
  // Same-origin by default: the vite dev server (and the exposed preview
  // tunnel) proxies /socket to the match server, so this works without a
  // second exposed port. Production build's static host will need the
  // same proxy rule (or a direct wss:// URL) — see docs/PROTOCOL.md.
  const proto = loc.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${loc.host}/socket`;
}

// Dev/QA only: ?minFighterPx=<n> raises the camera's min-fighter-size
// legibility floor. The floor only engages on viewports narrower or shorter
// than any browser I can drive for testing, so this is the only way to watch
// the follow path live rather than trusting unit tests alone.
export function devMinFighterPx(search: string): number | null {
  const raw = new URLSearchParams(search).get('minFighterPx');
  if (raw === null) return null;
  const px = Number(raw);
  return Number.isFinite(px) && px > 0 ? px : null;
}

// URLSearchParams.get() gives null for a missing param and '' for an empty
// one, and Number() turns both into a finite 0 -- so a bare ?mode=timedKO
// used to start a 0-tick match and a bare ?mode=stocks a 0-stock fighter
// (issue #141). Only a finite positive number may override the sim default.
function positiveNumber(raw: string | null): number | null {
  if (raw === null || raw === '') return null;
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? n : null;
}

export interface LocalMatchParams {
  crowd20: boolean;
  seed: number;
  arenaOverride: string | null;
  settingsOverride: Partial<MatchSettings> | undefined;
}

/** Dev/QA switches for the local (offline, single-device) harness. All of
 * them are no-ops for a normal player, who never sets any of these. */
export function localMatchParams(search: string, nowMs: number): LocalMatchParams {
  const params = new URLSearchParams(search);
  // ?crowd20=1 fills local practice mode with all 8 characters cycled to
  // fill 20 slots, so a crowded match can be screenshotted without needing
  // 20 real connections. Local practice mode never touches the netcode, so
  // this has no effect on real online matches.
  const crowd20 = params.get('crowd20') === '1';
  // ?seed=<n> makes a crowd20 (or ordinary local) match reproducible run
  // to run -- default falls back to the wall clock like before. ?arena=<id>
  // pins the stage instead of deriving it from the seed (see issue #19); an
  // unknown/absent id leaves arena selection exactly as before
  // (seed-derived). See docs/LOCAL_CROWD_TESTING.md.
  const seedParam = params.get('seed');
  const seed = seedParam !== null && Number.isFinite(Number(seedParam))
    ? Number(seedParam) & 0xffffffff
    : nowMs & 0xffffffff;
  const arenaParam = params.get('arena');
  const arenaOverride = isKnownArenaId(arenaParam) ? arenaParam : null;
  // ?mode=timedKO drives the local (offline) harness -- including
  // ?crowd20=1 -- through Timed Brawl instead of Battle Royale, the only
  // way to see the Timed Brawl HUD/end screen with a real 20-fighter
  // crowd, since the preview tunnel used for browser verification doesn't
  // proxy the websocket upgrade a real online match needs (see
  // docs/LOCAL_CROWD_TESTING.md). ?timeLimit=<seconds> shortens the match
  // for faster QA loops; Battle Royale stays the unconditional default
  // with neither present.
  const modeParam = params.get('mode');
  const timeLimitParam = params.get('timeLimit');
  // ?mode=stocks&stocks=<n> drives the same local harness through Stocks
  // instead. ?stocks=<n> overrides the starting life count (default: the
  // sim's own stocks default, 2).
  const stocksParam = params.get('stocks');
  const timeLimitSeconds = positiveNumber(timeLimitParam);
  const stocksCount = positiveNumber(stocksParam);
  // #152: a param can pass positiveNumber() and still round to 0 in the
  // derived units -- ?timeLimit=0.001 -> 0 ticks, ?stocks=0.4 -> 0 stocks.
  // Treat those exactly like a missing param: fall back to the sim default
  // instead of starting a 0-tick or 0-stock match.
  const timeLimitTicks = timeLimitSeconds === null ? null : Math.round(timeLimitSeconds * 60);
  const startingStocks = stocksCount === null ? null : Math.round(stocksCount);
  const settingsOverride: Partial<MatchSettings> | undefined =
    modeParam === 'timedKO'
      ? {
          winCondition: 'timedKO',
          ...(timeLimitTicks !== null && timeLimitTicks > 0
            ? { timeLimitTicks }
            : {}),
        }
      : modeParam === 'stocks'
        ? {
            winCondition: 'stocks',
            ...(startingStocks !== null && startingStocks > 0
              ? { startingStocks }
              : {}),
          }
        : undefined;
  return { crowd20, seed, arenaOverride, settingsOverride };
}
