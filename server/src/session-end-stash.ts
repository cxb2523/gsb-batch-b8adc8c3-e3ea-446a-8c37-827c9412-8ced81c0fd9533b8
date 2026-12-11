// Shared session-end stashing & stale-incumbent retirement helpers (#174).
// Kept separate from server/src/index.ts so handler/lifecycle tests can
// exercise the real retireConn path without starting the HTTP/WS server.
import type { ClientConn, PendingSessionEnd } from './client-conn.ts';
import type { Match } from './match.ts';

export interface SessionEndStashDeps {
  pendingSessionEnds: Map<string, PendingSessionEnd>;
  seatKey: (matchId: string, slot: number) => string;
  emitSessionEndOnce: (conn: ClientConn, match: Match) => void;
}

/**
 * Stashes a departing live seat's telemetry context for a potential resume,
 * or emits immediately if the match has already ended. Shared between the
 * normal WebSocket `close` handler and `retireConn` so self-healed resumes
 * adopt `profile`, `lastReport`, `reconnectCount`, and `requeuedAtJoin`.
 */
export function stashOrEmitSessionEnd(
  deps: SessionEndStashDeps,
  conn: ClientConn,
): void {
  if (!conn.match || conn.spectating || conn.slot < 0) return;
  if (conn.match.phase === 'ended') {
    deps.emitSessionEndOnce(conn, conn.match);
    return;
  }
  deps.pendingSessionEnds.set(deps.seatKey(conn.match.id, conn.slot), {
    profile: conn.profile,
    lastReport: conn.lastReport,
    reconnectCount: conn.reconnectCount,
    requeuedAtJoin: conn.requeuedAtJoin,
  });
}

export interface RetireConnDeps extends SessionEndStashDeps {
  clients: Map<string, ClientConn>;
  watcherSet: (matchId: string) => Set<string>;
  syncWatcherCount: (match: Match) => void;
}

/**
 * Retires a stale incumbent connection before handing its seat to a resume.
 * Stashes the incumbent's pending telemetry context BEFORE marking it
 * superseded/disconnected, so `handleResume` adopts it cleanly while the old
 * socket's eventual belated `close` event remains a no-op.
 */
export function retireIncumbentConn(
  deps: RetireConnDeps,
  conn: ClientConn,
): void {
  const hadLiveSeat = conn.match && !conn.spectating && conn.slot >= 0 && !conn.superseded;
  conn.superseded = true;
  if (hadLiveSeat && conn.match) {
    stashOrEmitSessionEnd(deps, conn);
    conn.match.markDisconnected(conn.slot);
  }
  deps.clients.delete(conn.id);
  // removeAllListeners() strips the socket's 'close' handler, so remove conn.id
  // from watchers explicitly to avoid leaking stale ids into syncWatcherCount.
  if (conn.match) {
    deps.watcherSet(conn.match.id).delete(conn.id);
    deps.syncWatcherCount(conn.match);
  }
  try {
    conn.ws.removeAllListeners();
    conn.ws.terminate();
  } catch {
    // best-effort cleanup of an already-dead socket
  }
}
