/* Wavedash platform settlement adapter.
 *
 * Injected only into the Wavedash build (tools/build-wavedash.mjs); the raw
 * index.html never loads this file. It wraps the game's global endGame() and
 * turns the game's canonical, frozen RoundResult (the same snapshot the debrief
 * panel is painted from) into Wavedash achievement / leaderboard calls.
 *
 * Consistency and exactly-once guarantees:
 *  - One RoundResult per round, with a unique roundId, produced by the game's
 *    Settlement module. The panel and every platform payload derive from it.
 *  - Each (roundId, kind, id) is claimed in a shared ledger before any platform
 *    call, so repeated endGame() calls, re-entrant frame paths, double script
 *    injection or a second wrapper can never produce duplicate submissions.
 *  - Achievement predicates use the panel's own rounded accuracy, so a panel
 *    showing 60% always earns SHARPSHOOTER.
 *  - All platform work is async and fully guarded; the debrief is already on
 *    screen before this adapter runs and a missing platform is a clean no-op.
 *  - Retries are bounded (three backoff attempts) and only happen after a hard
 *    throw / rejected promise / explicit failure. The happy path creates no
 *    timers, listeners or per-round objects that outlive the round.
 */
(function () {
  'use strict';

  /* Install once even if the file is injected twice (built page + manual tag). */
  if (window.__ironholdWavedashAdapter && window.__ironholdWavedashAdapter.installed) return;

  var adapter = window.__ironholdWavedashAdapter = {
    installed: true,
    version: 2,
    dispatches: [],     // one entry per settled round seen by this adapter
    platformCalls: [],  // bounded diagnostic log of Wavedash invocations
    pendingTimers: 0
  };

  /* Shared across every adapter instance / wrapper layer on the page. */
  var ledger = window.__ironholdSettlementLedger || (window.__ironholdSettlementLedger = {
    rounds: Object.create(null),  // roundId -> true (claim gate)
    order: [],                     // insertion order for bounded pruning
    keys: Object.create(null)     // roundId|kind|id -> true
  });

  function claimRound(roundId) {
    if (!roundId || ledger.rounds[roundId]) return false;
    ledger.rounds[roundId] = true;
    ledger.order.push(roundId);
    /* Bound the ledger for very long sessions: keep the newest 256 rounds. */
    while (ledger.order.length > 256) {
      var old = ledger.order.shift();
      delete ledger.rounds[old];
    }
    return true;
  }

  function claimKey(key) {
    if (ledger.keys[key]) return false;
    ledger.keys[key] = true;
    return true;
  }

  function logCall(api, args, roundId) {
    adapter.platformCalls.push({ api: api, roundId: roundId || null,
                                 args: Array.prototype.slice.call(args) });
    if (adapter.platformCalls.length > 500) adapter.platformCalls.shift();
  }

  function getW() {
    return window.Wavedash || null;
  }

  var initFor = null;
  function ensureInit() {
    var W = getW();
    if (!W) return null;
    if (initFor === W) return W;
    initFor = W;
    try { if (typeof W.updateLoadProgressZeroToOne === 'function') W.updateLoadProgressZeroToOne(1); } catch (e) {}
    try {
      var p = W.init ? W.init({ debug: false }) : null;
      if (p && typeof p.catch === 'function') p.catch(function () {});
    } catch (e) {}
    try {
      var s = W.requestStats ? W.requestStats() : null;
      if (s && typeof s.catch === 'function') s.catch(function () {});
    } catch (e) {}
    return W;
  }

  /* Bounded retry schedule. Each key gets at most one chain; the timer is
     tracked so tests/diagnostics can observe that nothing is left pending. */
  var RETRY_DELAYS = [700, 2000, 4500];
  function scheduleRetry(run, attempt) {
    var delay = RETRY_DELAYS[attempt];
    if (delay === undefined) return;   // chain terminates: no lingering timers
    adapter.pendingTimers++;
    var t = setTimeout(function () {
      adapter.pendingTimers = Math.max(0, adapter.pendingTimers - 1);
      run(attempt + 1);
    }, delay);
    /* Do not keep the page alive solely for a retry. */
    if (t && typeof t.unref === 'function') { try { t.unref(); } catch (e) {} }
  }

  /* Unlock one achievement exactly once per round. The platform's set call is
     an idempotent unlock; we never use getAchievement as a gate because the SDK
     may answer asynchronously (a thenable is truthy and used to suppress the
     write entirely — the "achievement never lights" symptom). */
  function submitAchievement(result, id) {
    var key = result.roundId + '|ach|' + id;
    if (!claimKey(key)) return;

    function run(attempt) {
      var W = ensureInit();
      if (!W || typeof W.setAchievement !== 'function') return;  // no platform: quiet no-op
      var ret;
      try {
        logCall('setAchievement', [id, true], result.roundId);
        ret = W.setAchievement(id, true);
      } catch (e) {
        scheduleRetry(run, attempt);
        return;
      }
      if (ret && typeof ret.then === 'function') {
        ret.then(function () { /* accepted */ }, function () { scheduleRetry(run, attempt); });
      } else if (ret === false) {
        /* Synchronous API reporting explicit failure. */
        scheduleRetry(run, attempt);
      }
    }
    run(0);
  }

  /* Leaderboard id is resolved once for the page; a failed lookup is not cached
     as null forever (the chain clears the promise so a later round can retry). */
  var boardPromise = null;
  function getBoard(W) {
    if (!boardPromise) {
      boardPromise = Promise.resolve()
        .then(function () { return W.getOrCreateLeaderboard('clear-time', 0, 2); })
        .then(function (r) {
          if (r && r.success && r.data && r.data.id) return r.data.id;
          if (r && r.id) return r.id;
          return null;
        })
        .catch(function () { boardPromise = null; return null; });
    }
    return boardPromise;
  }

  function submitClearTime(result) {
    var key = result.roundId + '|board|clear-time';
    if (!claimKey(key)) return;
    var W = ensureInit();
    if (!W || typeof W.getOrCreateLeaderboard !== 'function' ||
        typeof W.uploadLeaderboardScore !== 'function') return;

    /* Same integer milliseconds the panel's m:ss is floored from. */
    var score = Math.round(result.elapsedMs);
    getBoard(W).then(function (boardId) {
      if (!boardId) return;
      var ret;
      try {
        logCall('uploadLeaderboardScore', [boardId, score, true], result.roundId);
        ret = W.uploadLeaderboardScore(boardId, score, true);
      } catch (e) { return; }
      if (ret && typeof ret.catch === 'function') ret.catch(function () {});
    }).catch(function () {});
  }

  /* Map one canonical result to the platform record set. */
  function dispatch(result) {
    if (!result || !result.roundId) return;
    if (!claimRound(result.roundId)) return;   // one fan-out per round, ever

    var earned = [];
    if (result.kills > 0) earned.push('FIRST_KILL');
    if (result.headshots >= 5) earned.push('FIVE_HEADSHOTS');
    if (result.win) {
      earned.push('SECTOR_CLEARED');
      if (result.elapsedMs < 90000) earned.push('CLEAR_UNDER_90');
      /* Use the rounded panel accuracy, not the raw ratio, so the displayed
         percentage and the achievement threshold cannot disagree. */
      if (result.shots > 0 && result.accuracy >= 60) earned.push('SHARPSHOOTER');
      submitClearTime(result);
    }
    for (var i = 0; i < earned.length; i++) submitAchievement(result, earned[i]);

    adapter.dispatches.push({
      roundId: result.roundId,
      seq: result.seq,
      win: result.win,
      kills: result.kills,
      headshots: result.headshots,
      accuracy: result.accuracy,
      elapsedMs: result.elapsedMs,
      timeText: result.timeText,
      achievements: earned.slice(),
      clearTimeSubmitted: !!result.win
    });
    if (adapter.dispatches.length > 256) adapter.dispatches.shift();
  }
  adapter.dispatch = dispatch;

  /* Primary seam: wrap the game's global endGame. The game returns the frozen
     RoundResult, so the adapter never reads mutable G state after a restart. */
  var originalEnd = window.endGame;
  function wrappedEndGame(win) {
    var result;
    try {
      result = originalEnd ? originalEnd.apply(this, arguments) : undefined;
    } catch (err) {
      /* The debrief itself failed: do not fabricate platform records. */
      throw err;
    }
    if (!result || typeof result !== 'object') {
      result = window.__ironholdLastRound || null;   // fallback for other builds
    }
    try { dispatch(result); } catch (e) { /* platform adapter must not break game */ }
    return result;
  }
  wrappedEndGame.__ironholdWrapped = true;
  window.endGame = wrappedEndGame;

  /* Second seam: the game publishes the settlement event inside endGame. This
     keeps submission working if the hook was initialised before the game script
     (e.g. an init-script injection) or if another wrapper later replaces
     window.endGame. The round ledger makes the two paths mutually idempotent. */
  try {
    window.addEventListener('ironhold:round-settled', function (e) {
      try { dispatch(e.detail); } catch (err) {}
    });
  } catch (e) {}

  /* Platform may already be present when this script runs (the normal build). */
  ensureInit();
})();
