import { DurableObject } from "cloudflare:workers";
import {
  GUEST_ID_PATTERN,
  MAX_BINARY_BYTES,
  MAX_GUESTS,
  MAX_TEXT_BYTES,
  PROTOCOL_VERSION,
  ROLES,
  ROOM_ID_PATTERN,
  decodePackets,
  decodeSeatPackets,
  encodePackets,
  encodeSeatPackets,
  isPeerMessage,
  parseControl,
} from "./protocol.js";
import { allocateSeat } from "./seats.js";
import { json } from "./http.js";
import { UsageTally } from "./usage.js";

// 4002 is ours: the room (or the host on behalf of the room) reclaimed a seat whose socket looked dead.
const CLOSE = { replaced: 4001, reclaimed: 4002, protocol: 4003, full: 4004, tooBig: 1009 };

// A pump sends a text ping every 2 s from its own worker loop, so a guest socket with no inbound frame for this
// long belongs to a page that crashed, was closed without a close frame, or a network route died. The host retires
// its view earlier (~15 s) and asks for the seat back; this sweep is the relay-side backstop and also wakes the DO
// via an alarm while guests are connected.
const SILENT_MS = 25000;
const SWEEP_ALARM_MS = 5000;
// Attachment writes are the durable liveness record across DO hibernation; throttle them per socket.
const SEEN_ATTACH_MS = 2000;

// Token buckets per socket. Binary frames over the limit are dropped without a word, as a lossy network would; the
// game's own netcode retransmits what matters. The host carries traffic for up to three guests, hence more room.
const LIMITS = {
  guest: { binaryRate: 400, binaryBurst: 800, textRate: 20, textBurst: 40 },
  host: { binaryRate: 1200, binaryBurst: 2400, textRate: 80, textBurst: 160 },
};

const positiveMs = (value, fallback) => {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : fallback;
};

/**
 * One room: a host and up to MAX_GUESTS guests. Guests only ever talk to the host. Game data passes through
 * untouched; the room only regroups host batches per guest and stamps guest traffic with its seat.
 *
 * Sockets use the hibernation API, so who-is-who lives in socket tags ("host", "guest", "guest:<id>", "seat:<n>")
 * and attachments rather than only in memory. Reconnecting with the same role (host) or guest id replaces the old
 * socket and reclaims the same seat; seat identity memory is bounded and TTL'd (see seats.js).
 */
export class RoomRelay extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.env = env;
    this.buckets = new Map(); // rate limits; starting over after hibernation is fine
    this.tally = new UsageTally(ctx, env);
    // Last inbound frame per socket in the live instance (the attachment keeps a throttled copy across hibernation).
    this.seen = new Map();
    // Sockets we have told to close but whose closing handshake is not over yet: they no longer hold a seat and must
    // not count as occupancy or receive routed traffic.
    this.closing = new WeakSet();
    // Sockets for which a peer-present:false was already emitted by an explicit reclaim, so their close handler
    // does not announce the leave a second time.
    this.announced = new WeakSet();
    // Seat allocation is a read-modify-write of persisted memory plus socket acceptance; serialize the whole
    // critical section so two joins racing for the last free seat (or the same id twice) cannot double-assign.
    this.seatLock = Promise.resolve();
    this.silentMs = positiveMs(env?.ROOM_SILENT_MS, SILENT_MS);
    this.sweepMs = positiveMs(env?.ROOM_SWEEP_MS, SWEEP_ALARM_MS);
    this.sweptAt = 0;
  }

  async fetch(request) {
    const room = request.headers.get("x-room");
    const role = request.headers.get("x-role");
    const guestId = request.headers.get("x-guest-id");
    const upgrade = request.headers.get("Upgrade")?.toLowerCase() === "websocket";
    if (!ROOM_ID_PATTERN.test(room ?? "") || !ROLES.includes(role) || !upgrade) return json({ error: "invalid_room_request" }, 400);
    if (role === "guest" && !GUEST_ID_PATTERN.test(guestId ?? "")) return json({ error: "invalid_guest_id" }, 400);

    const [client, server] = Object.values(new WebSocketPair());
    if (role === "host") {
      await this.acceptHost(server, room);
      return new Response(null, { status: 101, webSocket: client });
    }

    const placed = await this.acceptGuest(server, guestId, room);
    if (!placed.ok) return new Response(null, { status: 101, webSocket: client });

    this.tally.add(0, 1);
    const host = this.host();
    this.send(server, { t: "welcome", v: PROTOCOL_VERSION, role, seat: placed.seat, peer: host !== null });
    if (host) this.send(host, { t: "peer", seat: placed.seat, present: true });
    this.armSweep();
    return new Response(null, { status: 101, webSocket: client });
  }

  /** Serialized guest join: allocate, persist the table, replace same-id sockets and accept. */
  acceptGuest(server, guestId, room) {
    const run = this.seatLock.then(() => this.placeGuest(server, guestId, room));
    // Keep the chain alive even if one placement fails; the caller reads the result.
    this.seatLock = run.then(
      () => {},
      () => {},
    );
    return run;
  }

  async placeGuest(server, guestId, room) {
    const now = Date.now();
    const live = this.open("guest").map((socket) => {
      const info = socket.deserializeAttachment();
      return { seat: info?.seat, id: info?.id ?? null };
    });
    const remembered = (await this.ctx.storage.get("seats")) ?? {};
    const { seat, memory } = allocateSeat({ guestId, live, memory: remembered, now, maxSeats: MAX_GUESTS });
    if (!seat) {
      server.accept();
      this.send(server, { t: "error", code: "room_full" });
      this.close(server, CLOSE.full, "Room full");
      return { ok: false };
    }
    await this.ctx.storage.put("seats", memory);

    // Same guest id (reload, Rejoin, or a rapid duplicate click) takes its seat back and replaces the older socket.
    for (const old of this.ctx.getWebSockets(`guest:${guestId}`)) {
      if (old === server) continue;
      this.send(old, { t: "error", code: "replaced" });
      this.close(old, CLOSE.replaced, "Replaced by a new connection");
      this.closing.add(old);
      this.seen.delete(old);
    }

    this.ctx.acceptWebSocket(server, ["guest", `guest:${guestId}`, `seat:${seat}`]);
    server.serializeAttachment({ room, role: "guest", seat, id: guestId, joinedAt: now, lastSeenAt: now });
    this.seen.set(server, now);
    return { ok: true, seat };
  }

  async acceptHost(server, room) {
    const now = Date.now();
    for (const old of this.ctx.getWebSockets("host")) {
      this.send(old, { t: "error", code: "replaced" });
      this.close(old, CLOSE.replaced, "Replaced by a new connection");
      this.closing.add(old);
      this.seen.delete(old);
    }
    this.ctx.acceptWebSocket(server, ["host"]);
    server.serializeAttachment({ room, role: "host", seat: 0, id: null, joinedAt: now, lastSeenAt: now });
    this.seen.set(server, now);
    this.tally.add(0, 1);
    this.send(server, { t: "welcome", v: PROTOCOL_VERSION, role: "host", guests: this.guestSeats() });
    for (const guest of this.guests()) this.send(guest, { t: "peer", present: true });
    this.armSweep();
  }

  /** Periodic liveness sweep even when no guest sends anything (the alarm wakes a hibernated room). */
  armSweep() {
    try {
      this.ctx.storage.setAlarm(Date.now() + this.sweepMs);
    } catch {
      // alarms are unavailable in some local harnesses; message-driven sweeping still runs
    }
  }

  async alarm() {
    this.sweepSilent();
    if (this.guests().length > 0) {
      try {
        await this.ctx.storage.setAlarm(Date.now() + this.sweepMs);
      } catch {
        // ignore
      }
    }
  }

  webSocketMessage(socket, payload) {
    this.tally.add(1, 0);
    const info = socket.deserializeAttachment();
    if (!info || !ROLES.includes(info.role)) {
      this.close(socket, CLOSE.protocol, "Unknown connection");
      return;
    }
    this.touch(socket, info);
    this.maybeSweep();
    const limits = LIMITS[info.role];
    if (typeof payload === "string") this.onText(socket, info, payload, limits);
    else this.onBinary(socket, info, payload, limits);
  }

  /** Records liveness in memory and, throttled, in the socket attachment (survives DO hibernation). */
  touch(socket, info) {
    const now = Date.now();
    this.seen.set(socket, now);
    if (info.role === "guest" && now - (info.lastSeenAt ?? 0) >= SEEN_ATTACH_MS) {
      try {
        socket.serializeAttachment({ ...info, lastSeenAt: now });
      } catch {
        // socket closing; its close handler cleans up
      }
    }
  }

  onText(socket, info, payload, limits) {
    if (payload.length > MAX_TEXT_BYTES) {
      this.close(socket, CLOSE.tooBig, "Text frame too large");
      return;
    }
    if (!this.take(socket, "text", limits.textRate, limits.textBurst)) {
      this.send(socket, { t: "error", code: "rate_limited" });
      return;
    }
    const message = parseControl(payload);
    // The host reclaims a seat whose player it has given up on; nobody else may send this and it is never relayed.
    if (message?.t === "evict") {
      if (info.role === "host") this.reclaimSeat(message.seat);
      else this.send(socket, { t: "error", code: "bad_message" });
      return;
    }
    if (!isPeerMessage(message)) {
      this.send(socket, { t: "error", code: "bad_message" });
      return;
    }
    if (info.role === "guest") {
      const host = this.host();
      if (host) this.send(host, { ...message, from: info.seat });
    } else if (message.to === undefined) {
      for (const guest of this.guests()) this.forward(guest, payload);
    } else {
      const guest = this.guestAt(message.to);
      if (guest) this.forward(guest, payload);
    }
  }

  onBinary(socket, info, payload, limits) {
    if (payload.byteLength > MAX_BINARY_BYTES) {
      this.close(socket, CLOSE.tooBig, "Binary frame too large");
      return;
    }
    if (!this.take(socket, "binary", limits.binaryRate, limits.binaryBurst)) return;

    if (info.role === "guest") {
      const host = this.host();
      const packets = host ? decodePackets(payload) : null;
      if (packets) this.forward(host, encodeSeatPackets(packets.map((packet) => ({ seat: info.seat, packet }))));
      return;
    }
    const items = decodeSeatPackets(payload);
    if (!items) return;
    const perSeat = new Map();
    for (const { seat, packet } of items) {
      if (!perSeat.has(seat)) perSeat.set(seat, []);
      perSeat.get(seat).push(packet);
    }
    for (const [seat, packets] of perSeat) {
      const guest = this.guestAt(seat);
      if (guest) this.forward(guest, encodePackets(packets));
    }
  }

  webSocketClose(socket, code, reason) {
    this.leave(socket);
    // The runtime leaves the closing handshake to us.
    this.close(socket, code === 1005 || code === 1006 ? 1000 : code, reason);
  }

  webSocketError(socket) {
    this.leave(socket);
    this.close(socket, CLOSE.protocol, "WebSocket error");
  }

  leave(socket) {
    this.buckets.delete(socket);
    this.seen.delete(socket);
    this.tally.flush();
    const info = socket.deserializeAttachment();
    if (!info || !ROLES.includes(info.role)) return;
    // A socket replaced by a newer one leaves while its successor is already open: nobody needs to hear about it.
    if (info.role === "host") {
      if (this.open("host", socket).length) return;
      for (const guest of this.guests()) this.send(guest, { t: "peer", present: false });
      return;
    }
    if (this.open(`guest:${info.id}`, socket).length) return;
    // reclaimSocket() already announced the loss; the close event must not duplicate it.
    if (this.announced.has(socket)) return;
    const host = this.host();
    if (host) this.send(host, { t: "peer", seat: info.seat, present: false });
  }

  /** Host request or liveness sweep: close whatever still holds this seat and tell the host it is free. */
  reclaimSeat(seat) {
    if (!Number.isInteger(seat) || seat < 1 || seat > MAX_GUESTS) return;
    for (const socket of this.open(`seat:${seat}`)) this.reclaimSocket(socket);
  }

  reclaimSocket(socket) {
    const info = socket.deserializeAttachment();
    this.send(socket, { t: "error", code: "evicted" });
    this.close(socket, CLOSE.reclaimed, "Seat reclaimed");
    this.closing.add(socket);
    this.announced.add(socket);
    this.seen.delete(socket);
    // Do NOT delete the guest-id -> seat memory: the same player's Rejoin must come back to this exact seat/colour.
    if (info?.role === "guest") {
      const host = this.host();
      if (host) this.send(host, { t: "peer", seat: info.seat, present: false });
    }
  }

  sweepSilent() {
    const now = Date.now();
    for (const socket of this.guests()) {
      const info = socket.deserializeAttachment();
      const last = this.seen.get(socket) ?? info?.lastSeenAt ?? info?.joinedAt ?? now;
      if (now - last > this.silentMs) {
        console.log(`[room] reclaiming silent guest seat=${info?.seat} id=${info?.id} age=${now - last}ms`);
        this.reclaimSocket(socket);
      }
    }
  }

  /** Cheap enough to run on every frame/message, but no need to sweep more than once every couple of seconds. */
  maybeSweep() {
    const now = Date.now();
    if (now - (this.sweptAt ?? 0) < 2000) return;
    this.sweptAt = now;
    this.sweepSilent();
  }

  /** Open sockets with a tag, minus `except` (getWebSockets also lists sockets that are closing). */
  open(tag, except) {
    return this.ctx.getWebSockets(tag).filter((s) => s !== except && s.readyState === 1 && !this.closing.has(s));
  }

  host() {
    return this.open("host")[0] ?? null;
  }

  guests() {
    return this.open("guest");
  }

  guestAt(seat) {
    return Number.isInteger(seat) ? this.open(`seat:${seat}`)[0] ?? null : null;
  }

  guestSeats() {
    return [...new Set(this.guests().map((s) => s.deserializeAttachment()?.seat).filter(Boolean))].sort();
  }

  take(socket, kind, rate, burst) {
    const now = Date.now();
    let bucket = this.buckets.get(socket);
    if (!bucket) this.buckets.set(socket, (bucket = { binary: { tokens: burst, at: now }, text: { tokens: burst, at: now } }));
    const state = bucket[kind];
    state.tokens = Math.min(burst, state.tokens + ((now - state.at) / 1000) * rate);
    state.at = now;
    if (state.tokens < 1) return false;
    state.tokens -= 1;
    return true;
  }

  send(socket, message) {
    this.forward(socket, JSON.stringify(message));
  }

  forward(socket, payload) {
    try {
      socket.send(payload);
    } catch {
      // closed in the meantime; its close handler cleans up
    }
  }

  close(socket, code, reason) {
    try {
      socket.close(code, reason);
    } catch {
      // already closed
    }
  }
}
