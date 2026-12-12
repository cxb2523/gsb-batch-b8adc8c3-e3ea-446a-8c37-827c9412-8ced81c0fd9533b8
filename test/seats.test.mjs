// Pure seat-table rules for one room: identity reuse, reclamation, race-shaped occupancy and bounded memory.
//   node test/seats.test.mjs
import assert from "node:assert/strict";
import { allocateSeat, pruneSeatMemory, SEAT_MEMORY_MAX, SEAT_MEMORY_TTL_MS } from "../relay/src/seats.js";

let now = 1_000_000;
const at = (ms) => {
  now = ms;
};
const alloc = (guestId, live = [], memory = {}, extra = {}) => allocateSeat({ guestId, live, memory, now, ...extra });

// Three fresh guests take seats 1, 2, 3 in order.
{
  let memory = {};
  const seats = [];
  for (const id of ["a", "b", "c"]) {
    const r = alloc(id, [], memory);
    assert.notEqual(r.seat, 0);
    seats.push(r.seat);
    memory = r.memory;
  }
  assert.deepEqual(seats, [1, 2, 3]);
  assert.deepEqual(Object.keys(memory).sort(), ["a", "b", "c"]);
  console.log("ok  first three guests fill seats 1..3");
}

// A same-id reconnect while its old socket is still open gets the SAME seat (the old socket is ignored for itself).
{
  const memory = { a: { seat: 2, at: now } };
  const live = [{ seat: 2, id: "a" }]; // old socket not replaced yet
  const r = alloc("a", live, memory);
  assert.equal(r.seat, 2);
  assert.equal(r.memory.a.seat, 2);
  console.log("ok  same-id reconnect reclaims its seat over the still-open old socket");
}

// A cleanly closed seat is reusable by a newcomer even though identity memory still ranks it reserved.
{
  const memory = { a: { seat: 1, at: now }, b: { seat: 2, at: now }, c: { seat: 3, at: now } };
  const live = [
    { seat: 1, id: "a" },
    { seat: 2, id: "b" },
  ]; // c closed
  const r = alloc("d", live, memory);
  assert.equal(r.seat, 3, "newcomer takes the freed seat 3");
  assert.equal(r.memory.c, undefined, "the old identity loses the seat mapping");
  assert.deepEqual(r.memory.d, { seat: 3, at: now });
  console.log("ok  closed seat is recycled to a newcomer");
}

// The room is full of live sockets of other ids: a fourth id is refused (seat 0), never assigned a fourth seat.
{
  const memory = { a: { seat: 1, at: now }, b: { seat: 2, at: now }, c: { seat: 3, at: now } };
  const live = [
    { seat: 1, id: "a" },
    { seat: 2, id: "b" },
    { seat: 3, id: "c" },
  ];
  const r = alloc("d", live, memory);
  assert.equal(r.seat, 0);
  console.log("ok  fourth live guest is refused");
}

// Eviction must not erase identity memory: the same id comes back to the exact seat while the closing socket is
// filtered out of `live` by the room's closing set.
{
  const memory = { rafa: { seat: 2, at: now } };
  const afterEvict = []; // reclaimed socket filtered by open()/closing set
  const r = alloc("rafa", afterEvict, memory);
  assert.equal(r.seat, 2);
  console.log("ok  evicted player reclaims the same seat and identity");
}

// A duplicate join with the same id while the first new socket is already live still resolves to one seat.
{
  let memory = {};
  const first = alloc("dup", [], memory);
  memory = first.memory;
  const second = alloc("dup", [{ seat: first.seat, id: "dup" }], memory);
  assert.equal(second.seat, first.seat);
  assert.equal(Object.values(second.memory).filter((e) => e.seat === first.seat).length, 1);
  console.log("ok  repeated same-id join produces no second seat");
}

// Concurrent DIFFERENT ids racing the last free seat: the just-accepted socket is treated as occupied, so the loser
// is refused rather than double-assigned (the room additionally serializes the whole critical section).
{
  const memory = { a: { seat: 1, at: now }, b: { seat: 2, at: now } };
  const r = alloc("d", [{ seat: 1, id: "a" }, { seat: 2, id: "b" }, { seat: 3, id: "c" }], {
    ...memory,
    c: { seat: 3, at: now },
  });
  assert.equal(r.seat, 0);
  console.log("ok  racing last-seat claimants cannot share a seat");
}

// Long churn with many distinct ids keeps the live invariant: one mapping per seat, so the table never grows with
// the number of people who ever joined.
{
  at(0);
  let memory = {};
  for (let i = 0; i < 500; i += 1) {
    const r = alloc(`id-${i}`, [], memory);
    assert.notEqual(r.seat, 0);
    memory = r.memory;
    assert.ok(Object.keys(memory).length <= 3, `one mapping per seat, got ${Object.keys(memory).length}`);
  }
  console.log("ok  500 join/leave cycles keep the seat table at <= 3 entries");
}

// A legacy table with many colliding mappings is pruned and LRU-bounded.
{
  at(10_000_000);
  const legacy = {};
  for (let i = 0; i < SEAT_MEMORY_MAX + 80; i += 1) legacy[`legacy-${i}`] = { seat: (i % 3) + 1, at: now - 1000 - i };
  const r = alloc("newcomer", [], legacy);
  assert.notEqual(r.seat, 0);
  assert.ok(Object.keys(r.memory).length <= SEAT_MEMORY_MAX, `capped at ${SEAT_MEMORY_MAX}, got ${Object.keys(r.memory).length}`);
  assert.ok(r.memory.newcomer, "the claimant (newest) is kept by the LRU cap");
  console.log("ok  legacy colliding seat table is compacted and capped");
}

// Malformed memory entries are ignored rather than crashing allocation.
{
  const r = alloc("x", [], { broken: null, badSeat: { seat: 99, at: now }, noAt: { seat: 1 } });
  assert.equal(r.seat, 1);
  assert.deepEqual(r.memory.x, { seat: 1, at: now });
  console.log("ok  malformed memory entries are discarded");
}

// Memories past the TTL expire; an expired identity does not reserve its old seat.
{
  at(SEAT_MEMORY_TTL_MS + 1);
  const pruned = pruneSeatMemory({ old: { seat: 1, at: 0 }, fresh: { seat: 2, at: now - 1000 } }, now);
  assert.equal(pruned.old, undefined);
  assert.ok(pruned.fresh);
  const r = alloc("new", [], { old: { seat: 1, at: 0 } });
  assert.equal(r.seat, 1);
  console.log("ok  seat memory expires after the TTL");
}

console.log("seats: all passed");
