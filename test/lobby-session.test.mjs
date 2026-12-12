// Host lobby / start-gate / rejoin identity behavior without a browser or the real engine.
//   node test/lobby-session.test.mjs
import assert from "node:assert/strict";
import { SLOT } from "../src/engine/builds.js";
import { hostRoster, guestRoster, LEFT_VISIBLE_MS } from "../src/session/lobby.js";
import { guestArrived, guestLeft, onControl, GUEST_SILENT_MS } from "../src/session/messages.js";
import { hostTick } from "../src/session/host.js";

// The page pieces lobby/host read (window.five.screen, document dataset, location) are stubbed on the globals.
const screenRef = { value: "ready" };
globalThis.window = { five: { get screen() { return screenRef.value; }, views: [] } };
globalThis.document = { documentElement: { dataset: { map: "zombie_theater", mode: "" } } };
globalThis.location = { pathname: "/bsz/kino", search: "", href: "https://vel.gg/bsz/kino" };

let now = 10_000;
Date.now = () => now;
const setNow = (value) => {
  now = value;
};
const advance = (ms) => {
  now += ms;
};

// Per-seat server slots the stub engine reports, keyed by the host queue port the tick matches on.
const slotStates = new Map();
const engine = {
  Module: { _KB_CoopWait: () => {} },
  serverSlots: () => [...slotStates.entries()].map(([port, state]) => ({ slot: port - 100, state, loopback: true, port })),
  codeTimeScale: () => 1,
  int: () => 0,
  menuOpen: () => false,
  dvar: () => 0,
  setDvar: () => true,
  command: () => true,
  holdServer() {},
  keepClientAlive() {},
};

function makeHost() {
  const sent = [];
  const session = {
    mode: "host",
    name: "Allan",
    guests: new Map(),
    joinTurn: null,
    joinTurnAt: 0,
    stats: { rtts: {} },
    engine,
    queues: { seats: { 1: { port: 101 }, 2: { port: 102 }, 3: { port: 103 } } },
    zone: "zombie_theater",
    hash: "abc",
    gameSettings: [],
    peer: true,
    gate: false,
    startAlone: false,
    startAssessment: { blockers: [] },
    sentLobby: null,
    sentLobbyAt: 0,
    note: () => {},
    build: { introState: 0 },
    pump: { postMessage: (message) => sent.push(message) },
  };
  return { session, sent };
}

const stateFrom = (session, seat, name, phase = "connected") =>
  onControl(session, { t: "state", from: seat, phase, name });
const setSlot = (seat, state = SLOT.active) => slotStates.set(100 + seat, state);
const evicts = (sent) => sent.filter((m) => m.type === "send" && m.message?.t === "evict").map((m) => m.message.seat);
const rowAt = (session, seat) => hostRoster(session, now).players[seat]; // players[0] is the host; seat s is index s

// Three guests arrive, report connected names and get active engine slots: every row is Ready and the gate is open.
{
  setNow(10_000);
  slotStates.clear();
  const { session } = makeHost();
  for (const [seat, name] of [[1, "Rafa"], [2, "Leo"], [3, "Bruno"]]) {
    guestArrived(session, seat);
    stateFrom(session, seat, name);
    setSlot(seat);
  }
  hostTick(session);
  assert.deepEqual([1, 2, 3].map((s) => rowAt(session, s).status), ["ready", "ready", "ready"]);
  assert.deepEqual([1, 2, 3].map((s) => rowAt(session, s).name), ["Rafa", "Leo", "Bruno"]);
  assert.equal(session.gate, false);
  assert.equal(session.startAssessment.blockers.length, 0);
  console.log("ok  all three connected guests show Ready and the start gate is open");
}

// A ready guest goes quiet: one tick retires it, the row becomes Disconnected (name kept), the gate blocks with a
// named "lost" warning and the relay is asked to reclaim the zombie socket.
{
  setNow(20_000);
  slotStates.clear();
  const { session, sent } = makeHost();
  guestArrived(session, 1);
  stateFrom(session, 1, "Rafa");
  setSlot(1);
  hostTick(session);
  assert.equal(rowAt(session, 1).status, "ready");

  advance(GUEST_SILENT_MS + 1000);
  hostTick(session);
  const g = session.guests.get(1);
  assert.equal(g.present, false);
  assert.ok(g.goneAt, "the record is marked gone");
  assert.deepEqual(evicts(sent), [1], "the host asks the relay to free seat 1");
  const row = rowAt(session, 1);
  assert.equal(row.status, "disconnected");
  assert.equal(row.tone, "bad");
  assert.equal(row.name, "Rafa", "the name stays on the row for the rejoin");
  assert.equal(session.gate, true, "the host cannot start over the lost seat");
  assert.equal(session.startAssessment.lost, true);
  assert.equal(session.startAssessment.blockers[0].name, "Rafa");
  console.log("ok  silent ready guest becomes Disconnected and blocks the start with a named warning");
}

// A clean relay leave (page closed) immediately drops Ready to Reconnecting; the same seat's Rejoin restores the
// exact row, name and colour position and clears the gate.
{
  setNow(30_000);
  slotStates.clear();
  const { session } = makeHost();
  guestArrived(session, 2);
  stateFrom(session, 2, "Leo");
  setSlot(2);
  hostTick(session);

  guestLeft(session, 2); // relay delivered peer present:false
  hostTick(session); // the host server slot is still lingering, as in reality
  let row = rowAt(session, 2);
  assert.equal(row.status, "reconnecting");
  assert.equal(row.name, "Leo");
  assert.equal(session.gate, true);
  assert.equal(session.startAssessment.lost, true);

  // The player clicks Rejoin: same tab, same guest id -> same relay seat -> same host record.
  guestArrived(session, 2);
  assert.equal(session.guests.get(2).state.name, "Leo", "arrival keeps the name before the new state arrives");
  stateFrom(session, 2, "Leo");
  hostTick(session);
  row = rowAt(session, 2);
  assert.equal(row.n, 3, "colour/row position is seat 2 -> player 3 (yellow)");
  assert.equal(row.status, "ready");
  assert.equal(row.name, "Leo");
  assert.equal(session.gate, false);
  console.log("ok  clean leave + same-seat rejoin keeps row, colour and name and reopens the gate");
}

// A guest still loading holds the gate with a non-lost (on-the-way) assessment; Start now is the explicit override.
{
  setNow(40_000);
  slotStates.clear();
  const { session } = makeHost();
  guestArrived(session, 1); // no state yet: the new page is opening the room
  hostTick(session);
  assert.equal(rowAt(session, 1).status, "loading");
  assert.equal(session.gate, true);
  assert.equal(session.startAssessment.lost, false);
  session.startAlone = true;
  hostTick(session);
  assert.equal(session.gate, false, "Start now releases the hold");
  console.log("ok  loading seat holds the gate; Start now overrides it");
}

// After LEFT_VISIBLE_MS without a slot the row is forgotten and becomes a free seat that no longer blocks start;
// a clean leave never spams evict (the relay already closed the socket).
{
  setNow(100_000);
  slotStates.clear();
  const { session, sent } = makeHost();
  guestArrived(session, 3);
  stateFrom(session, 3, "Bruno");
  guestLeft(session, 3);
  assert.deepEqual(evicts(sent), []);
  advance(LEFT_VISIBLE_MS + 1);
  hostTick(session);
  assert.equal(rowAt(session, 3).status, "free");
  assert.equal(rowAt(session, 3).name, "");
  assert.equal(session.gate, false);
  assert.equal(session.startAssessment.blockers.length, 0);
  console.log("ok  an aged-out row frees the seat and stops blocking; clean leave sends no evict");
}

// A present guest whose page reports ended/failed is shown disconnected and blocks the start as lost.
{
  setNow(200_000);
  slotStates.clear();
  const { session } = makeHost();
  guestArrived(session, 1);
  stateFrom(session, 1, "Rafa", "failed");
  hostTick(session);
  assert.equal(rowAt(session, 1).status, "disconnected");
  assert.equal(session.gate, true);
  assert.equal(session.startAssessment.lost, true);
  console.log("ok  a guest reporting failure is treated as a lost seat");
}

// Pump-level traffic (the pump's 2 s ping or game packets) keeps a seat live even when the page's own control
// heartbeats are stale (a background tab throttles its timers); stale traffic retires the seat like a dead connection.
{
  setNow(300_000);
  slotStates.clear();
  const { session, sent } = makeHost();
  guestArrived(session, 1);
  stateFrom(session, 1, "Rafa"); // heardAt = 300000
  setSlot(1);
  hostTick(session);
  assert.equal(rowAt(session, 1).status, "ready");

  now = 330_000; // page heartbeat 30 s stale
  session.stats.seatAt = { 1: 330_000 }; // but the host pump just received frames from seat 1
  hostTick(session);
  assert.equal(session.guests.get(1).present, true);
  assert.equal(rowAt(session, 1).status, "ready");
  assert.equal(session.gate, false);

  session.stats.seatAt = { 1: 300_000 }; // traffic is stale too
  hostTick(session);
  assert.equal(session.guests.get(1).present, false);
  assert.equal(rowAt(session, 1).status, "disconnected");
  assert.ok(evicts(sent).includes(1));
  console.log("ok  pump traffic keeps a throttled background seat ready; stale traffic retires it");
}

// The guest's own roster row is always filled from its saved name and its own phase, regardless of the host copy.
{
  const session = {
    seat: 1, // relay seat 1 is player number 2 (the blue row, players[1])
    name: "Rafa",
    stats: { rtt: 42 },
    phase: "connected",
    hostState: { screen: "ready" },
    lobby: {
      players: [
        { n: 1, name: "Allan", host: true, status: "lobby", tone: "ok" },
        { n: 2, name: "??", status: "ready", tone: "ok" },
        { n: 3, name: "", status: "free", tone: "" },
        { n: 4, name: "", status: "free", tone: "" },
      ],
    },
  };
  const players = guestRoster(session);
  assert.equal(players[1].n, 2);
  assert.equal(players[1].name, "Rafa");
  assert.equal(players[1].status, "ready");
  assert.equal(players[1].ping, 42);
  console.log("ok  guest roster keeps the player's own name on the reconnect seat");
}

console.log("lobby-session: all passed");
