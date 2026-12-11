// Issue #150: a superseded OnlineMatchFlow.begin() must not revive its
// stale match once its awaited init() finally settles.
//
// The race: begin() #1 builds NetMatch #1 and awaits its init(). The
// player clicks again (Retry, Play again, an invite link) and begin() #2
// stops and destroys NetMatch #1 -- but its init() is still pending, so
// that stop() removes listeners init() has not added yet, and the
// renderer destroy() lands before Pixi has built anything to release.
// When init() #1 then settles it re-attaches its window listeners and a
// live renderer, and begin() #1 used to carry on and connect() a second
// socket next to the real match.
//
// The fake NetMatch below models exactly that: init() attaches listeners
// and a live renderer when it settles, stop()/destroy() take them away
// whenever they are called. Behavioural, through the real begin() and the
// real initWithTimeout; only NetMatch is swapped, via OnlineMatchFlow's
// NetMatchFactory constructor argument.
//
// LocalMatchFlow has the same gap but cannot be loaded in Node (match.ts
// uses constructor parameter properties, which type stripping rejects),
// so its guard is pinned at source level, like attract-mode-teardown.test.ts.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { OnlineMatchFlow, type OnlineMatchContext } from '../src/flow/online-match.ts';
import { MatchSession } from '../src/flow/match-session.ts';
import { createRendererFailureHandling } from '../src/flow/renderer-failure.ts';
import type { NetMatch } from '../src/net-match.ts';
import type { MatchOverlay } from '../src/ui/match-overlay.ts';

class FakeNetMatch {
  readonly input = {};
  connectCalls = 0;
  stopCalls = 0;
  listenersAttached = false;
  rendererLive = false;
  readonly renderer = {
    destroy: (): void => {
      this.rendererLive = false;
    },
  };
  private readonly initGate: Promise<void>;

  constructor(initGate: Promise<void>) {
    this.initGate = initGate;
  }

  init(_parent: HTMLElement): Promise<void> {
    return this.initGate.then(() => {
      this.listenersAttached = true;
      this.rendererLive = true;
    });
  }

  connect(_name: string, _characterId?: string): void {
    this.connectCalls += 1;
  }

  stop(): void {
    this.stopCalls += 1;
    this.listenersAttached = false;
  }
}

/** Any widget begin() pokes (hide/show/reset/leave...): every method is a no-op. */
function noopWidget(): never {
  return new Proxy({}, { get: (_target, key) => (key === 'then' ? undefined : () => undefined) }) as never;
}

function fakeContext(session: MatchSession): OnlineMatchContext {
  const matchOverlay = { show: () => undefined, hide: () => undefined } as unknown as MatchOverlay;
  return {
    session,
    canvasRoot: { innerHTML: '' } as HTMLDivElement,
    audio: noopWidget(),
    hud: noopWidget(),
    matchOverlay,
    spectatorBanner: noopWidget(),
    titleScreen: {
      leave: () => undefined,
      startScreen: { playerName: 'Tester', selectedCharacterId: 'placeholder' },
    } as never,
    endScreens: { winScreen: noopWidget(), timedBrawlEndScreen: noopWidget() } as never,
    inMatchButtons: noopWidget(),
    touchControls: noopWidget(),
    controlsHint: noopWidget(),
    isTouchActive: () => false,
    preferences: noopWidget(),
    rendererFailure: createRendererFailureHandling(matchOverlay),
    spectateChip: noopWidget(),
    eliminationRatingOffer: noopWidget(),
    eliminationRatingPanel: noopWidget(),
    matchIntro: noopWidget(),
    startCountdown: noopWidget(),
    attackHint: noopWidget(),
    netStatus: noopWidget(),
    waitingScreen: noopWidget(),
    feedbackPanel: noopWidget(),
  };
}

// begin() reads `location` and schedules its HUD loop with
// requestAnimationFrame; neither exists in Node. Installed for the test's
// own duration only, and put back exactly as found: the app suite shares
// one process (--test-isolation=none) with other files that set and
// delete these same globals. The HUD loop is only scheduled, never run.
async function withBrowserGlobals(run: () => Promise<void>): Promise<void> {
  const g = globalThis as Record<string, unknown>;
  const fakes: Record<string, unknown> = {
    location: { search: '', protocol: 'http:', host: 'localhost', origin: 'http://localhost' },
    requestAnimationFrame: () => 0,
  };
  const saved = Object.keys(fakes).map((key) => ({ key, had: key in g, value: g[key] }));
  Object.assign(g, fakes);
  try {
    await run();
  } finally {
    for (const { key, had, value } of saved) {
      if (had) g[key] = value;
      else Reflect.deleteProperty(g, key);
    }
  }
}

test('a begin() superseded while its NetMatch init is pending never connects and tears that match down', () => withBrowserGlobals(async () => {
  let releaseFirstInit!: () => void;
  const first = new FakeNetMatch(new Promise<void>((resolve) => { releaseFirstInit = resolve; }));
  const second = new FakeNetMatch(Promise.resolve());
  const queue = [first, second];
  const session = new MatchSession();
  const flow = new OnlineMatchFlow(fakeContext(session), () => queue.shift() as unknown as NetMatch);

  const firstBegin = flow.begin();
  const secondBegin = flow.begin(true);
  await secondBegin;

  // The newer match proceeds normally while the older init is still pending.
  assert.equal(second.connectCalls, 1, 'the current match connects');
  assert.equal(session.netMatch, second as unknown as NetMatch);

  // Now the stale init settles, re-attaching listeners and a live renderer.
  releaseFirstInit();
  await firstBegin;

  assert.equal(first.connectCalls, 0, 'the superseded match must never connect');
  assert.equal(first.listenersAttached, false, 'the window listeners its late init re-attached are removed');
  assert.equal(first.rendererLive, false, 'the renderer its late init built is destroyed');
  assert.equal(session.netMatch, second as unknown as NetMatch, 'the newer match keeps the session');
  assert.equal(second.stopCalls, 0, 'the newer match is left alone');
  assert.equal(second.rendererLive, true);
  assert.equal(second.connectCalls, 1);
}));

test('LocalMatchFlow.begin() checks its generation after init and tears a superseded match down before start()', () => {
  const local = readFileSync(new URL('../src/flow/local-match.ts', import.meta.url), 'utf8');
  const awaitAt = local.indexOf("initWithTimeout(localMatch.init(canvasRoot), 'local match')");
  const guardAt = local.indexOf('if (!session.isCurrent(generation)) {', awaitAt);
  const startAt = local.indexOf('localMatch.start();', awaitAt);
  assert.ok(awaitAt > 0 && guardAt > awaitAt, 'the generation guard must come right after the awaited init');
  assert.ok(startAt > guardAt, 'and before the loop is started');
  const guard = local.slice(guardAt, startAt);
  assert.match(guard, /localMatch\.stop\(\);/);
  assert.match(guard, /localMatch\.renderer\.destroy\(\);/);
  assert.match(guard, /if \(session\.match === localMatch\) session\.match = null;/);
  assert.match(guard, /return;\s*\}\s*$/);
});
