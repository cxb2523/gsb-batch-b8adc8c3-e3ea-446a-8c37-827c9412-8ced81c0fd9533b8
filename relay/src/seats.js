// Pure seat-table rules for one room (one host + up to MAX_GUESTS guests). No Cloudflare or browser APIs here, so the
// allocation / reclamation semantics can be unit tested with a fake clock and a fake list of live sockets.
//
// A seat is a number 1..MAX_GUESTS; the player colour and the lobby row are derived from that number (player n is
// seat n-1), so a returning player must be handed the same seat. Each guest is known by a stable id (the extension
// keeps it in sessionStorage for the tab; a Rejoin reloads the same tab). The Durable Object persists
// `memory`: guestId -> { seat, at } across hibernation and DO restarts.
import { MAX_GUESTS } from "./protocol.js";

// Identity memories older than this no longer reserve a seat: a player who has been away that long is a new arrival.
export const SEAT_MEMORY_TTL_MS = 30 * 60_000;
// Hard cap on persisted identity entries. One seat maps to at most one current identity (enforced on every claim),
// so real churn keeps the table at roughly MAX_GUESTS entries; the cap only bounds legacy/corrupt tables.
export const SEAT_MEMORY_MAX = 128;

/** Drops expired or malformed identity memories. Returns a new object. */
export function pruneSeatMemory(memory, now, ttl = SEAT_MEMORY_TTL_MS, maxSeats = MAX_GUESTS) {
  const out = {};
  for (const [id, entry] of Object.entries(memory ?? {})) {
    if (
      entry &&
      Number.isInteger(entry.seat) &&
      entry.seat >= 1 &&
      entry.seat <= maxSeats &&
      Number.isFinite(entry.at) &&
      now - entry.at <= ttl
    ) {
      out[id] = { seat: entry.seat, at: entry.at };
    }
  }
  return out;
}

/**
 * Picks the seat for a connecting guest.
 *
 * `live` is the current set of open guest sockets as `{ seat, id }`. The claimant's own previous socket (same id,
 * which a replacement close is about to remove) is ignored for occupancy: a reload, a Rejoin or a rapid double
 * connect must get its old seat back instead of seeing it as taken by itself.
 *
 * Returns `{ seat, memory }`; `seat === 0` means the room is full and the caller must refuse the connection. The
 * returned memory is the updated, bounded table the caller persists.
 */
export function allocateSeat({
  guestId,
  live,
  memory,
  now,
  maxSeats = MAX_GUESTS,
  ttl = SEAT_MEMORY_TTL_MS,
  memoryMax = SEAT_MEMORY_MAX,
}) {
  const mem = pruneSeatMemory(memory, now, ttl, maxSeats);

  const taken = new Set();
  for (const socket of live ?? []) {
    if (Number.isInteger(socket?.seat) && socket.seat >= 1 && socket.seat <= maxSeats && socket.id !== guestId) {
      taken.add(socket.seat);
    }
  }

  const own = mem[guestId];
  let seat = own && Number.isInteger(own.seat) ? own.seat : 0;
  if (!seat || taken.has(seat)) {
    const free = [];
    for (let s = 1; s <= maxSeats; s += 1) if (!taken.has(s)) free.push(s);
    // Prefer a free seat nobody's identity still remembers, so a returning player is not displaced; then lowest.
    const reserved = new Set(Object.values(mem).map((entry) => entry.seat));
    seat = free.find((s) => !reserved.has(s)) ?? free[0] ?? 0;
  }
  if (!seat) return { seat: 0, memory: mem };

  // One seat belongs to one identity: forget any other id still mapped to it; refresh the claimant's mapping.
  for (const [id, entry] of Object.entries(mem)) {
    if (entry.seat === seat && id !== guestId) delete mem[id];
  }
  mem[guestId] = { seat, at: now };

  // Bound the persisted table by least-recently-seen so years of invites cannot grow DO storage forever.
  const ids = Object.keys(mem);
  if (ids.length > memoryMax) {
    ids.sort((a, b) => mem[a].at - mem[b].at);
    for (const id of ids.slice(0, ids.length - memoryMax)) delete mem[id];
  }
  return { seat, memory: mem };
}
