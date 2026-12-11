// 2026-09-19: adds a `requeued` field to session telemetry -- true when a
// match was entered by clicking "Play again" on the elimination/match-end
// overlay or win screen, rather than the start screen's "Play online"
// button. This is the re-queue-loop metric. No jsdom is available here
// (see "Sim Core Implementation Notes"), so this pins the wiring at
// source level, same convention as webgl-context-loss.test.ts.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (rel: string): string => readFileSync(new URL(rel, import.meta.url), 'utf8');
const main = read('../src/main.ts');
const online = read('../src/flow/online-match.ts');
const endScreens = read('../src/flow/end-screens.ts');
const netMatch = readFileSync(new URL('../src/net-match.ts', import.meta.url), 'utf8');

test('beginOnlineMatch defaults requeued to false for the start-screen path', () => {
  assert.match(online, /async begin\(requeued = false, joinCode\?: string, spectate = false, autoContinued = false\): Promise<void>/);
  const startScreenIdx = main.indexOf("() => void online.begin());");
  assert.notEqual(startScreenIdx, -1, 'start screen must call online.begin() with no argument');
});

test('every "Play again" style action passes requeued=true into beginOnlineMatch', () => {
  const playAgainCallSites = [...online.matchAll(/label: 'Play again',[^}]*?onClick: (?:\(\)|\(auto\)) => void this\.begin\((true)(?:, undefined, false, auto === true)?\)/g)];
  assert.ok(playAgainCallSites.length >= 2, 'expected the elimination overlay and match-end overlay Play again buttons');
  for (const m of playAgainCallSites) {
    assert.equal(m[1], 'true', 'a Play again button must call begin(true)');
  }

  // The win screen / timed-brawl-end-screen rematch callback, and the
  // spectate-stall chip's own "Play again" control.
  assert.match(main, /new SpectateChip\(appRoot, \(\) => void online\.begin\(true\)\)/);
  // Both end screens share one onRematch callback (see flow/end-screens.ts).
  assert.match(endScreens, /new WinScreen\(parent, onRematch, onOpenFeedback\)/);
  assert.match(endScreens, /new TimedBrawlEndScreen\(parent, onRematch, onOpenFeedback\)/);
  assert.match(main, /online: \(autoContinued\) => void online\.begin\(true, undefined, false, autoContinued\),/);
});

test('beginOnlineMatch forwards requeued into the NetMatch constructor', () => {
  assert.match(online, /isQaSession\(location\.search\),\s*requestedArenaId\(location\.search\),\s*requeued,\s*this\.requestedJoinCode,\s*this\.requestedSpectate,\s*autoContinued,\s*\);/);
});

test('NetMatch accepts a requeued constructor param and carries it into the session report', () => {
  assert.match(netMatch, /requeued = false,\s*\n\s*joinCodeRequest\?: string,\s*\n\s*spectateRequest = false,\s*\n\s*autoContinued = false,\s*\n\s*\)\s*{/);
  assert.match(netMatch, /this\.requeued = requeued;/);
  assert.match(netMatch, /this\.autoContinued = autoContinued;/);
  assert.match(netMatch, /requeued: this\.requeued,/);
});

test('only the countdown paths mark a match autoContinued; clicks leave it false', () => {
  for (const file of ['win-screen.ts', 'timed-brawl-end-screen.ts']) {
    const src = readFileSync(new URL(`../src/ui/${file}`, import.meta.url), 'utf8');
    assert.match(src, /this\.autoContinue\.start\(\(\) => this\.onRematch\(true\)\);/, `${file} countdown must pass true`);
    assert.match(src, /this\.autoContinue\.cancel\(\);\s*onRematch\(\);/, `${file} click must pass nothing`);
  }
  const overlay = readFileSync(new URL('../src/ui/match-overlay.ts', import.meta.url), 'utf8');
  assert.match(overlay, /btn\.textContent = action\.label;\s*action\.onClick\(true\);/);
  assert.match(overlay, /this\.cancelCountdown\(\);\s*action\.onClick\(\);/);
  assert.match(endScreens, /\(autoContinued\?: boolean\): void => \{\s*if \(session\.lastMatchWasOnline\) \{\s*rematch\.online\(autoContinued === true\);/);
  assert.match(netMatch, /autoContinued: this\.autoContinued,/);
});
