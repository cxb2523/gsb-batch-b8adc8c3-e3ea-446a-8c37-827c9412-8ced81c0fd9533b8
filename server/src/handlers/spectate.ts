// Spectate-by-link hello handler, moved verbatim out of server/src/index.ts
// (#169). Shared server state comes in through HandlerDeps; see deps.ts.
import { PROTOCOL_VERSION } from '@bash-fighter/net/src/protocol.ts';
import type { ClientConn } from '../client-conn.ts';
import type { HandlerDeps } from './deps.ts';

/** Spectate-by-link (see [[Spectate by link]], ?watch=CODE): never
 *  creates or occupies a seat. `code` (sanitised HelloMessage.joinCode,
 *  read here as "the coded match to watch") is looked up across lobby
 *  and in-progress matches alike; an unknown/ended code, or no code at
 *  all, falls back to the current public match so the link never dead-
 *  ends in a blank screen. Only truly no live match anywhere closes the
 *  connection with an error. */
export function handleSpectateHello(deps: HandlerDeps, conn: ClientConn, code: string | undefined): void {
  let match = code ? deps.manager.findMatchByCode(code) : undefined;
  const fellBack = !match;
  if (!match) match = deps.manager.currentPublicMatch();
  if (!match) {
    deps.closeWithError(conn, 'no_match_to_spectate', 'no match is currently available to spectate');
    return;
  }
  conn.match = match;
  conn.slot = -1;
  conn.spectating = true;
  deps.watcherSet(match.id).add(conn.id);
  deps.syncWatcherCount(match);
  deps.logConn(conn, 'spectate_joined', { matchId: match.id, requestedCode: code, fellBack });
  deps.send(conn, {
    t: 'welcome',
    protocolVersion: PROTOCOL_VERSION,
    clientId: conn.id,
    slot: -1,
    matchId: match.id,
    resumeToken: null,
    resumed: false,
    ...(match.joinCode ? { joinCode: match.joinCode } : {}),
  });
  if (match.phase === 'lobby') {
    deps.broadcastLobby(match);
  } else {
    // Mirrors handleResume's rejoin-into-started-match path below: a
    // fresh spectator arriving mid-match needs the same one-time
    // matchStart snapshot everyone else got at the real start, sent
    // directly rather than waiting for a broadcast that already
    // happened before this connection existed.
    deps.send(conn, {
      t: 'matchStart',
      matchId: match.id,
      seed: match.seed,
      numFighters: match.seats.length,
      slot: -1,
      settings: match.getClientSettings() ?? {},
      arenaId: match.arenaId,
      names: match.seats.map((s) => s.name),
      characterIds: match.seats.map((s) => s.characterId),
    });
  }
}
