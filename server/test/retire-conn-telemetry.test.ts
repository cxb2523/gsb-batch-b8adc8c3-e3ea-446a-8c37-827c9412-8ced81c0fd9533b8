// Regression test for #174: retiring a stale incumbent during `handleResume`
// must stash its PendingSessionEnd context just like the normal `close` handler
// so the resumed seat preserves `profile`, `lastReport`, `requeuedAtJoin`, and
// increments `reconnectCount` (>= 1) in the emitted sessionEnd record.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { WebSocket } from 'ws';
import {
  PROTOCOL_VERSION,
  SnapshotStreamEncoder,
  type ClientSessionProfile,
  type SessionReportMessage,
} from '@bash-fighter/net/src/protocol.ts';
import type { ClientConn, PendingSessionEnd } from '../src/client-conn.ts';
import { handleResume } from '../src/handlers/resume.ts';
import type { HandlerDeps } from '../src/handlers/deps.ts';
import { RoomManager } from '../src/rooms.ts';
import { retireIncumbentConn, stashOrEmitSessionEnd } from '../src/session-end-stash.ts';
import { createStatsRecorder, type StoredSessionEndRecord } from '../src/stats-store.ts';
import type { Match, MatchEvents } from '../src/match.ts';

function fakeSocket(readyState: number): WebSocket & { terminated: boolean; listenersRemoved: boolean } {
  return {
    readyState,
    terminated: false,
    listenersRemoved: false,
    removeAllListeners() {
      this.listenersRemoved = true;
      return this;
    },
    terminate() {
      this.terminated = true;
    },
    send() {},
    close() {},
  } as unknown as WebSocket & { terminated: boolean; listenersRemoved: boolean };
}

function makeConn(id: string, readyState: number): ClientConn {
  return {
    id,
    ws: fakeSocket(readyState),
    match: null,
    slot: -1,
    spectating: false,
    helloed: true,
    superseded: false,
    snapshotEncoder: new SnapshotStreamEncoder(),
    profile: null,
    lastReport: null,
    connectedAt: Date.now(),
    reconnectCount: 0,
    requeuedAtJoin: false,
  };
}

function setupHarness(statsPath: string) {
  const statsRecorder = createStatsRecorder();
  const pendingSessionEnds = new Map<string, PendingSessionEnd>();
  const emittedSessionEnds = new Set<string>();
  const clients = new Map<string, ClientConn>();
  const watchers = new Map<string, Set<string>>();

  const seatKey = (matchId: string, slot: number) => `${matchId}:${slot}`;
  const watcherSet = (matchId: string) => {
    let set = watchers.get(matchId);
    if (!set) {
      set = new Set();
      watchers.set(matchId, set);
    }
    return set;
  };
  const syncWatcherCount = (match: { id: string; setWatcherCount: (n: number) => void }) => {
    match.setWatcherCount(watcherSet(match.id).size);
  };
  const emitSessionEndOnce = (connLike: ClientConn, match: Match) => {
    const key = seatKey(match.id, connLike.slot);
    if (emittedSessionEnds.has(key)) return;
    emittedSessionEnds.add(key);
    statsRecorder.recordSessionEnd(connLike, match);
  };

  let manager!: RoomManager;
  const noopMatchEvents = (matchId: string): MatchEvents => ({
    onStart() {},
    onLobbyUpdate() {},
    onSnapshot() {},
    onEliminated() {},
    onMatchSummary() {},
    onMatchEnd() {},
    onSeatGraceExpired(slot: number) {
      const m = manager.getMatch(matchId);
      const key = seatKey(matchId, slot);
      const pending = pendingSessionEnds.get(key);
      if (m && pending) {
        pendingSessionEnds.delete(key);
        emitSessionEndOnce({ ...makeConn('expired', WebSocket.CLOSED), slot, ...pending }, m);
      }
    },
  });

  manager = new RoomManager(noopMatchEvents, 2, 2);

  const deps: HandlerDeps = {
    manager,
    pendingSessionEnds,
    send() {},
    closeWithError(_c, code, message) {
      throw new Error(`unexpected error frame ${code}: ${message}`);
    },
    logConn() {},
    watcherSet,
    syncWatcherCount,
    broadcastLobby() {},
    findIncumbentConn(matchId, slot) {
      for (const c of clients.values()) {
        if (!c.spectating && c.match?.id === matchId && c.slot === slot) return c;
      }
      return undefined;
    },
    retireConn(conn) {
      retireIncumbentConn(
        {
          pendingSessionEnds,
          seatKey,
          emitSessionEndOnce,
          clients,
          watcherSet,
          syncWatcherCount,
        },
        conn,
      );
    },
    seatKey,
  };

  return {
    manager,
    pendingSessionEnds,
    clients,
    watcherSet,
    syncWatcherCount,
    emitSessionEndOnce,
    seatKey,
    deps,
  };
}

test('resuming over a stale incumbent stashes telemetry via retireConn and emits reconnectCount >= 1 (#174)', () => {
  const prevStatsPath = process.env.STATS_LOG_PATH;
  const dir = mkdtempSync(path.join(tmpdir(), 'bf-retire-'));
  const statsPath = path.join(dir, 'stats.jsonl');
  process.env.STATS_LOG_PATH = statsPath;

  let match: Match | undefined;
  try {
    const h = setupHarness(statsPath);
    const profile: ClientSessionProfile = { touchActive: true, viewportWidth: 412, viewportHeight: 915 };
    const report: SessionReportMessage = {
      t: 'sessionReport',
      frameMedianMs: 16.5,
      frameP95Ms: 24.0,
      inputTicks: 120,
      firstInputMs: 250,
    };

    const joinA = h.manager.joinLobby('Alice', undefined, false, undefined, true);
    h.manager.joinLobby('Bob');
    match = joinA.match;
    h.manager.startNow(match);
    match.stop(); // Clear the 60Hz tick interval while keeping phase='playing' and resumeToken active.

    const slotA = joinA.slot;
    const tokenA = match.seats[slotA]!.resumeToken!;

    const incumbent = makeConn('conn-old', WebSocket.CLOSING);
    incumbent.match = match;
    incumbent.slot = slotA;
    incumbent.profile = profile;
    incumbent.lastReport = report;
    incumbent.requeuedAtJoin = true;
    h.clients.set(incumbent.id, incumbent);
    h.watcherSet(match.id).add(incumbent.id);

    const resumed = makeConn('conn-new', WebSocket.OPEN);
    h.clients.set(resumed.id, resumed);
    assert.equal(PROTOCOL_VERSION > 0, true);

    // Resume arrives while the stale incumbent still sits in `clients` with
    // readyState !== OPEN (the exact self-heal path that calls retireConn).
    handleResume(h.deps, resumed, tokenA);

    assert.equal(incumbent.superseded, true);
    assert.equal(resumed.slot, slotA);
    assert.equal(resumed.reconnectCount, 1);
    assert.deepEqual(resumed.profile, profile);
    assert.deepEqual(resumed.lastReport, report);
    assert.equal(resumed.requeuedAtJoin, true);
    assert.equal(h.pendingSessionEnds.has(h.seatKey(match.id, slotA)), false);

    // Match ends -> normal close emits the single sessionEnd record.
    match.phase = 'ended';
    stashOrEmitSessionEnd(
      {
        pendingSessionEnds: h.pendingSessionEnds,
        seatKey: h.seatKey,
        emitSessionEndOnce: h.emitSessionEndOnce,
      },
      resumed,
    );

    assert.equal(existsSync(statsPath), true);
    const records = readFileSync(statsPath, 'utf8')
      .split('\n')
      .filter((l) => l.trim().length > 0)
      .map((l) => JSON.parse(l) as StoredSessionEndRecord & { type: string })
      .filter((r) => r.type === 'sessionEnd');

    assert.equal(records.length, 1);
    assert.equal(records[0]!.reconnectCount >= 1, true);
    assert.equal(records[0]!.reconnectCount, 1);
    assert.equal(records[0]!.frameMedianMs, 16.5);
    assert.equal(records[0]!.inputTicks, 120);
    assert.equal(records[0]!.touchActive, true);
    assert.equal(records[0]!.requeued, true);
  } finally {
    match?.stop();
    if (prevStatsPath === undefined) delete process.env.STATS_LOG_PATH;
    else process.env.STATS_LOG_PATH = prevStatsPath;
  }
});

test('retireIncumbentConn on an already-superseded connection does not overwrite pendingSessionEnds or duplicate sessionEnd (#174)', () => {
  const prevStatsPath = process.env.STATS_LOG_PATH;
  const dir = mkdtempSync(path.join(tmpdir(), 'bf-retire-dup-'));
  const statsPath = path.join(dir, 'stats.jsonl');
  process.env.STATS_LOG_PATH = statsPath;

  let match: Match | undefined;
  try {
    const h = setupHarness(statsPath);
    const joinA = h.manager.joinLobby('Alice');
    h.manager.joinLobby('Bob');
    match = joinA.match;
    h.manager.startNow(match);
    match.stop();

    const slotA = joinA.slot;
    const stale = makeConn('conn-superseded', WebSocket.CLOSING);
    stale.match = match;
    stale.slot = slotA;
    stale.superseded = true;
    stale.reconnectCount = 0;

    // Newer connection already owns the pending stash with reconnectCount=2.
    const key = h.seatKey(match.id, slotA);
    h.pendingSessionEnds.set(key, {
      profile: { touchActive: false },
      lastReport: null,
      reconnectCount: 2,
      requeuedAtJoin: false,
    });

    h.deps.retireConn(stale);

    assert.equal(h.pendingSessionEnds.get(key)?.reconnectCount, 2);
    assert.equal(existsSync(statsPath), false);
  } finally {
    match?.stop();
    if (prevStatsPath === undefined) delete process.env.STATS_LOG_PATH;
    else process.env.STATS_LOG_PATH = prevStatsPath;
  }
});
