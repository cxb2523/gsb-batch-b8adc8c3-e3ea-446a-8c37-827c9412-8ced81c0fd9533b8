// Resume-token hello handler, moved verbatim out of server/src/index.ts
// (#169). Shared server state comes in through HandlerDeps; see deps.ts.
import { WebSocket } from 'ws';
import { PROTOCOL_VERSION } from '@bash-fighter/net/src/protocol.ts';
import type { ClientConn } from '../client-conn.ts';
import type { HandlerDeps } from './deps.ts';

/** Handles a `hello` that carries a `resume` token instead of joining a
 *  fresh lobby. Presenting a token is the ONLY path that can hand a
 *  connection someone else's seat -- there is no lookup by matchId+slot
 *  alone -- and a wrong/expired/already-connected token always fails with
 *  an explicit `error` frame rather than silently falling back to a new
 *  join, so a client bug can't accidentally end up spectating or dropped
 *  into a random lobby without knowing why. */
export function handleResume(deps: HandlerDeps, conn: ClientConn, token: string): void {
  let found = deps.manager.findReclaim(token);
  if (!found) {
    const held = deps.manager.findByAnyToken(token);
    if (held) {
      // Valid token, and the seat's bookkeeping says it's still connected.
      // That bookkeeping is only updated by the incumbent's own `close`
      // event though, which can lag well behind reality on a flaky mobile
      // connection. Check the incumbent's actual socket state before
      // trusting it -- if it is provably no longer OPEN, self-heal instead
      // of making this legitimately reconnecting player wait out someone
      // else's dead TCP session (which can take minutes).
      const incumbent = deps.findIncumbentConn(held.match.id, held.slot);
      if (incumbent && incumbent.ws.readyState !== WebSocket.OPEN) {
        deps.logConn(conn, 'stale_incumbent_retired', {
          matchId: held.match.id,
          slot: held.slot,
          staleReadyState: incumbent.ws.readyState,
        });
        deps.retireConn(incumbent);
        found = deps.manager.findReclaim(token);
      }
    }
  }
  if (!found) {
    if (deps.manager.isTokenForConnectedSeat(token)) {
      // Valid token, but that seat already has a live socket -- reject the
      // newcomer, never kick the incumbent.
      deps.logConn(conn, 'resume_rejected', { reason: 'resume_seat_taken' });
      deps.closeWithError(conn, 'resume_seat_taken', 'this seat already has an active connection');
    } else {
      deps.logConn(conn, 'resume_rejected', { reason: 'resume_invalid' });
      deps.closeWithError(conn, 'resume_invalid', 'resume token not recognised or expired');
    }
    return;
  }
  const { match, slot } = found;
  const seat = match.seats[slot];

  if (match.phase === 'ended') {
    deps.logConn(conn, 'resume_after_match_ended', { matchId: match.id, slot });
    // Told the outcome instead of erroring (edge case: reconnect after the
    // match already ended). The seat is not re-marked connected -- there is
    // no sim ticking any more to reconnect *to* -- this is purely informing
    // the client so it can show a result screen instead of hanging.
    conn.match = match;
    conn.slot = slot;
    // Never treat this as holding a live seat: there is nothing left to
    // disconnect from, and without this the ws 'close' handler's
    // hadLiveSeat check (`conn.match && !conn.spectating && conn.slot >= 0`)
    // would be true and emit a second, all-null sessionEnd record for a
    // seat that already produced one on its real disconnect -- the bug
    // fixed 2026-09-20. emitSessionEndOnce's own de-dup guards the same
    // case defensively even if this flag is ever missed.
    conn.spectating = true;
    deps.watcherSet(match.id).add(conn.id);
    deps.syncWatcherCount(match);
    deps.send(conn, {
      t: 'welcome',
      protocolVersion: PROTOCOL_VERSION,
      clientId: conn.id,
      slot,
      matchId: match.id,
      resumeToken: null,
      resumed: true,
    });
    const sim = match.sim;
    const resumeWinner = sim ? sim.getWinner() : null;
    console.log(`[matchEnd] ${JSON.stringify({ matchId: match.id, winner: resumeWinner, tick: match.tick, resolved: true, path: 'resume-into-ended' })}`);
    deps.send(conn, {
      t: 'matchEnd',
      winner: resumeWinner,
      leaderboard: sim ? sim.getLeaderboard() : [],
      tick: match.tick,
      // Rejoining a match that's already over: we don't know here whether
      // it finished naturally or was torn down early, but by the time a
      // client is asking to rejoin, either way there's a real leaderboard
      // to show -- treat as resolved so the client gives a result screen
      // instead of silently hanging.
      resolved: true,
    });
    return;
  }

  if (!match.reclaimSeat(slot)) {
    // Lost a race (e.g. grace timer fired between findReclaim and here, or
    // someone else's connection beat us to it) -- fail cleanly rather than
    // handing over a seat that is no longer actually reclaimable.
    deps.logConn(conn, 'resume_rejected', { reason: 'resume_expired', matchId: match.id, slot });
    deps.closeWithError(conn, 'resume_expired', 'seat is no longer reclaimable');
    return;
  }

  conn.match = match;
  conn.slot = slot;
  // Adopt whatever telemetry context the previous connection for this
  // seat had stashed on disconnect (see pendingSessionEnds docs above), so
  // the eventual single sessionEnd record for this seat's whole stay still
  // reflects its profile/report rather than starting blank, and cancel
  // that pending emission -- this connection now owns telling the seat's
  // story. joinedAt is untouched (Match keeps the original), so the
  // eventual sessionDurationSec still spans the whole stay including the
  // disconnected gap.
  const resumedKey = deps.seatKey(match.id, slot);
  const stashed = deps.pendingSessionEnds.get(resumedKey);
  if (stashed) {
    deps.pendingSessionEnds.delete(resumedKey);
    conn.profile = stashed.profile;
    conn.lastReport = stashed.lastReport;
    conn.reconnectCount = stashed.reconnectCount + 1;
    conn.requeuedAtJoin = stashed.requeuedAtJoin;
  }
  deps.watcherSet(match.id).add(conn.id);
  deps.syncWatcherCount(match);
  deps.logConn(conn, 'resume_succeeded');
  deps.send(conn, {
    t: 'welcome',
    protocolVersion: PROTOCOL_VERSION,
    clientId: conn.id,
    slot,
    matchId: match.id,
    resumeToken: seat.resumeToken,
    resumed: true,
  });
  // Re-tell the reconnecting client the match parameters (seed, arena,
  // names) so it can rebuild its sim from scratch rather than trusting any
  // stale client-side state -- it will resync from the very next
  // authoritative snapshot regardless.
  deps.send(conn, {
    t: 'matchStart',
    matchId: match.id,
    seed: match.seed,
    numFighters: match.seats.length,
    slot,
    settings: match.getClientSettings() ?? {},
    arenaId: match.arenaId,
    names: match.seats.map((s) => s.name),
    characterIds: match.seats.map((s) => s.characterId),
  });
}
