// Control messages between players (everything except game packets), and the host's bookkeeping of its guests.
import { MAX_GUESTS } from "../../relay/src/protocol.js";
import { currentGuns, currentHorde, currentZone, MAP_SLUGS } from "../game/page.js";
import { send } from "../net/pump.js";
import { followHostMap } from "./guest.js";
import { validSeat, VERSION } from "./session.js";

// Guests repeat their state (and a pause frame) every couple of seconds while the page's loop runs. A seat that has
// been unheard from for this long belongs to a page that stopped running (crashed renderer, frozen tab, dead route)
// even while its socket may still look open to the relay. Generous enough for background-tab timer clamping.
export const GUEST_SILENT_MS = 15000;

/**
 * Host: whether the seat's connection is alive right now. Two signals, either one fresh:
 *  - a control frame (state/pause) from the page's own tick;
 *  - any frame the host pump received from that seat (game packets or the pump's 2 s ping), which keeps flowing
 *    from the pump worker even when a background tab's main-thread timers are throttled.
 * Relay presence alone is weaker: a half-open socket can stay "open" at the relay after the page is gone.
 */
export function guestLive(g, now = Date.now(), session = null) {
  if (!g?.present) return false;
  const controlFresh = (g.heardAt ?? 0) > 0 && now - g.heardAt <= GUEST_SILENT_MS;
  const trafficAt = session?.stats?.seatAt?.[g.seat];
  const trafficFresh = Number.isFinite(trafficAt) && now - trafficAt <= GUEST_SILENT_MS;
  return controlFresh || trafficFresh;
}

export function onControl(session, message) {
  if (session.mode === "host") onHostMessage(session, message);
  else onGuestMessage(session, message);
}

function onHostMessage(session, message) {
  switch (message.t) {
    case "welcome":
      session.overQuota = null;
      session.error = null;
      for (const seat of Array.isArray(message.guests) ? message.guests : []) guestArrived(session, seat);
      break;
    case "peer":
      if (!validSeat(message.seat)) return;
      if (message.present) guestArrived(session, message.seat);
      else guestLeft(session, message.seat);
      break;
    case "state":
      if (validSeat(message.from)) {
        const record = guest(session, message.from);
        record.state = message;
        record.heardAt = Date.now();
        // A live control frame is proof the page is there, whatever a delayed relay peer event may have said.
        record.present = true;
        record.goneAt = 0;
      }
      break;
    case "pause":
      if (validSeat(message.from)) {
        const record = guest(session, message.from);
        record.pause = Boolean(message.on);
        record.heardAt = Date.now();
        record.present = true;
        record.goneAt = 0;
      }
      break;
    case "error":
      session.note(`relay error ${message.code}`);
      if (message.code === "over_quota") session.overQuota = { resetsAt: message.resetsAt ?? null };
      break;
  }
  session.peer = [...session.guests.values()].some((g) => g.present);
}

function onGuestMessage(session, message) {
  switch (message.t) {
    case "welcome": {
      session.overQuota = null;
      session.error = null;
      // A different seat means we are a new arrival: the old seat's host state (turn, ready, slot) is not ours.
      if (validSeat(message.seat) && session.seat && message.seat !== session.seat) session.hostState = null;
      session.seat = validSeat(message.seat) ? message.seat : null;
      session.peer = Boolean(message.peer);
      if (session.peer) introduce(session);
      break;
    }
    case "peer":
      session.peer = Boolean(message.present);
      if (session.peer) introduce(session);
      else {
        session.hostLeftAt = Date.now();
        session.remotePause = false;
      }
      session.note(`host ${session.peer ? "joined" : "left"} the room`);
      break;
    case "info":
      session.hostInfo = message;
      followHostMap(session);
      break;
    case "state":
      session.hostState = message;
      break;
    case "pause":
      session.remotePause = Boolean(message.on);
      break;
    case "lobby":
      if (Array.isArray(message.players)) session.lobby = message;
      break;
    case "pos":
      if (Array.isArray(message.o) && message.o.length === 3 && message.o.every(Number.isFinite)) {
        session.hostPos = { origin: message.o, at: Date.now() };
        rememberHostTrail(session, session.hostPos);
      }
      break;
    case "error":
      session.note(`relay error ${message.code}`);
      if (message.code === "room_full") session.fail("full", MAX_GUESTS + 1);
      if (message.code === "evicted") {
        // The host/relay reclaimed our seat because our page looked gone. Stop pretending we are connected and offer
        // Rejoin; the reload keeps the same guest id and therefore the same seat, colour and saved name.
        session.phase = "failed";
        session.fail("seatReclaimed");
      }
      if (message.code === "over_quota") session.overQuota = { resetsAt: message.resetsAt ?? null };
      break;
  }
}

/** The host's record for a seat, created on first use. */
export function guest(session, seat) {
  let record = session.guests.get(seat);
  if (!record) {
    record = {
      seat,
      present: false,
      state: null,
      pause: false,
      slot: null,
      leftAt: 0,
      heardAt: 0,
      goneAt: 0,
      evictAt: 0,
      kicks: 0,
      lastKickAt: 0,
      sent: {},
    };
    session.guests.set(seat, record);
  }
  return record;
}

function cleanRecordName(name) {
  const cleaned = String(name ?? "").replace(/[^\p{L}\p{N} _.-]/gu, "").replace(/\s+/g, " ").trim().slice(0, 16);
  return cleaned || null;
}

/**
 * A socket for this seat is live (first arrival, reload replacement, or a reconnect). The record and its last known
 * name are kept: the row is the player's identity for the seat (colour comes from the seat number), so a rejoin must
 * not flash to "Player N" or occupy a second row. Until the returning page reports its real phase, the row is shown
 * as joining with the kept name rather than as ready on the old engine slot.
 */
export function guestArrived(session, seat) {
  if (!validSeat(seat)) return;
  const record = guest(session, seat);
  if (!record.present) session.note(`player ${seat + 1} joined the room`);
  const keptName = cleanRecordName(record.state?.name);
  Object.assign(record, {
    present: true,
    pause: false,
    heardAt: Date.now(),
    goneAt: 0,
    evictAt: 0,
    sent: {},
    sentPause: undefined,
    state: keptName ? { phase: "rejoining", name: keptName } : null,
  });
  session.sentLobby = null;
  sendGameInfo(session, seat);
}

/** The relay reports this seat's socket gone (clean close; a replacement suppresses this path). */
export function guestLeft(session, seat) {
  const record = guest(session, seat);
  Object.assign(record, { present: false, leftAt: Date.now(), pause: false });
  session.note(`player ${seat + 1} left the room`);
}

/** Guest: tells the host where it is in the join process (and its name). Repeated, so a lost message heals. */
export function introduce(session) {
  send(session, { t: "state", phase: session.phase, v: VERSION, name: session.name });
  send(session, { t: "pause", on: Boolean(session.menuOpen) });
  session.sentPhase = session.phase;
  session.sentPhaseAt = Date.now();
}

/** Host: which map and game settings guests must load. */
export function sendGameInfo(session, to) {
  const zone = session.zone ?? currentZone();
  send(session, {
    t: "info",
    v: VERSION,
    hash: session.hash,
    zone,
    slug: MAP_SLUGS[zone] ?? null,
    horde: currentHorde(),
    guns: currentGuns(),
    gameArgs: session.gameSettings,
    ...(to ? { to } : {}),
  });
}

const TRAIL_STEP = 16;
const TRAIL_MS = 20000;

/** Where the host walked lately: floor a guest can be sent to without landing inside the host (see moveToHost). */
function rememberHostTrail(session, pos) {
  const trail = (session.hostTrail ??= []);
  const last = trail.at(-1);
  if (!last || Math.hypot(pos.origin[0] - last.origin[0], pos.origin[1] - last.origin[1], pos.origin[2] - last.origin[2]) >= TRAIL_STEP) trail.push(pos);
  while (trail.length && pos.at - trail[0].at > TRAIL_MS) trail.shift();
}
