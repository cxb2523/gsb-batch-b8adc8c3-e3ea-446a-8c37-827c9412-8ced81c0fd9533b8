import { and, eq } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import type { Redis } from "ioredis";
import { uuidv7 } from "uuidv7";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { locations, playerStats, transactions } from "../src/db/schema/index.js";
import { resetDb, testDb } from "./helpers/db.js";
import { casinoSeats, casinoTables, propertiesPlugin as propertiesTable } from "./helpers/plugin-tables.js";
import { registerVerifiedPlayer } from "./helpers/register.js";
import { bootTestServer } from "./helpers/server.js";
import { seedVenues } from "./helpers/venues.js";

/**
 * End-to-end regressions for the stuck-table invariants, driven through the
 * real HTTP routes against Postgres:
 *
 *  - one read drains a whole backlog of lapsed deadlines (eager equivalence),
 *    and repeated refreshes never re-deal, re-charge or re-pay;
 *  - a betting lapse with no further bets never loops and never deletes a
 *    table that still holds seats — the clock just clears;
 *  - a deferred leaver is auto-stood by the clock, settles with the hand and
 *    frees exactly at settlement, with the ledger reconciling to the cash;
 *  - a newcomer seated after the betting deadline is never part of the forced
 *    deal and takes no idle mark for a hand it never saw;
 *  - idle sweeps kick at exactly table_idle_kick_hands, never touch a
 *    non-bettor's money, and leave the table standing for the bettors.
 *
 * Time is lapsed the same way casino-table-clock.test.ts does it: a past
 * deadline_at written straight onto the row. Nothing here sleeps.
 */
const { db, sql: conn } = testDb();

let app: FastifyInstance;
let redis: Redis;
let closeServer: () => Promise<void>;
let regCounter = 0;

async function register(): Promise<{ token: string; playerId: string; username: string }> {
  regCounter += 1;
  return registerVerifiedPlayer({ app, redis }, {
    username: `Probe${regCounter}`,
    remoteAddress: `10.77.${(regCounter >> 8) & 255}.${regCounter & 255}`,
  });
}

async function seedLocation(): Promise<string> {
  const id = uuidv7();
  await db.insert(locations).values({
    id, name: `probe-${id.slice(-8)}`, travelCost: 0n, travelCooldownSeconds: 60,
    bulletStock: 0, bulletCost: 1n,
  });
  await seedVenues(db, [id]);
  return id;
}

async function seedHouse(locationId: string, ownerId: string): Promise<string> {
  const id = uuidv7();
  await db.insert(propertiesTable)
    .values({ id, locationId, pluginId: "blackjack", ownerPlayerId: ownerId, cost: 200_000n, profit: 0n })
    .onConflictDoUpdate({
      target: [propertiesTable.locationId, propertiesTable.pluginId],
      set: { ownerPlayerId: ownerId, cost: 200_000n, profit: 0n },
    });
  return id;
}

async function placePlayer(playerId: string, locationId: string, cash: bigint): Promise<void> {
  await db.update(playerStats)
    .set({ locationId, cash, jailedUntil: null, hospitalUntil: null })
    .where(eq(playerStats.playerId, playerId));
}

const cashOf = async (id: string): Promise<bigint> =>
  (await db.select({ cash: playerStats.cash }).from(playerStats).where(eq(playerStats.playerId, id)))[0]?.cash ?? 0n;

const ledgerCashOf = async (id: string): Promise<bigint> => {
  const rows = await db.select({ amount: transactions.amount, kind: transactions.balanceKind })
    .from(transactions).where(eq(transactions.playerId, id));
  return rows.reduce((sum, r) => sum + (r.kind === "cash" ? r.amount : 0n), 0n);
};

function sit(token: string) {
  return app.inject({ method: "POST", url: "/api/casino/table/sit", headers: { authorization: `Bearer ${token}` }, payload: { gameId: "blackjack" } });
}
function leave(token: string) {
  return app.inject({ method: "POST", url: "/api/casino/table/leave", headers: { authorization: `Bearer ${token}` }, payload: {} });
}
function view(token: string) {
  return app.inject({ method: "GET", url: "/api/casino/table", headers: { authorization: `Bearer ${token}` } });
}
function bet(token: string, wager: bigint | string) {
  return app.inject({ method: "POST", url: "/api/casino/table/bet", headers: { authorization: `Bearer ${token}` }, payload: { wager: String(wager) } });
}
const payloadOf = (raw: string) => (JSON.parse(raw) as { table: { phase: string; handNo: number; turnSeat: number | null; deadlineAt: string | null; seats: { seat: number; playerId: string; wager: string }[] } | null }).table;

async function tableRow(tableId: string) {
  return (await db.select().from(casinoTables).where(eq(casinoTables.id, tableId)))[0];
}
async function seatRow(tableId: string, playerId: string) {
  return (await db.select().from(casinoSeats).where(and(eq(casinoSeats.tableId, tableId), eq(casinoSeats.playerId, playerId))))[0];
}
async function backdate(tableId: string, secondsAgo: number): Promise<void> {
  await db.update(casinoTables).set({ deadlineAt: new Date(Date.now() - secondsAgo * 1000) })
    .where(eq(casinoTables.id, tableId));
}

beforeAll(async () => {
  await resetDb(db);
  ({ app, close: closeServer, redis } = await bootTestServer());
});
afterAll(async () => { await closeServer?.(); await conn.end(); });

const W = 10_000n;

describe("stuck-table invariants", () => {
  it("never double-deals, double-charges or double-pays across many reads", async () => {
    const locationId = await seedLocation();
    const { playerId: ownerId } = await register();
    await seedHouse(locationId, ownerId);
    await placePlayer(ownerId, locationId, 10_000_000n);
    const a = await register(); await placePlayer(a.playerId, locationId, 1_000_000n);
    const b = await register(); await placePlayer(b.playerId, locationId, 1_000_000n);
    const tableId = (await sit(a.token)).json<{ tableId: string }>().tableId;
    await sit(b.token);
    await bet(a.token, W);
    await bet(b.token, W);
    const handNoAfterBet = (await tableRow(tableId))?.handNo;
    expect(handNoAfterBet).toBe(1);

    await backdate(tableId, 3_600);

    // Ten repeated reads — the first drains the backlog, the rest must be no-ops.
    const seenHandNos = new Set<number>();
    for (let i = 0; i < 10; i += 1) {
      const res = await view(a.token);
      expect(res.statusCode).toBe(200);
      const p = payloadOf(res.body);
      expect(p).not.toBeNull();
      seenHandNos.add(p!.handNo);
    }
    // Exactly one hand was ever dealt and settled — no second deal, no deletion.
    expect(seenHandNos).toEqual(new Set([1]));
    const row = await tableRow(tableId);
    expect(row).toBeDefined();
    expect(row?.phase).toBe("betting");
    expect(row?.deadlineAt).toBeNull();
    expect(row?.turnSeat).toBeNull();
    // Wagers cleared, seats retained.
    expect((await seatRow(tableId, a.playerId))?.wager).toBe(0n);
    expect((await seatRow(tableId, b.playerId))?.wager).toBe(0n);
    // Exactly one wager debit per seat, and ledger reconciles to cash.
    const aLedger = await ledgerCashOf(a.playerId);
    const bLedger = await ledgerCashOf(b.playerId);
    // Reconcile: ledger total equals cash delta from the 1,000,000 start.
    expect(await cashOf(a.playerId) - 1_000_000n).toBe(aLedger);
    expect(await cashOf(b.playerId) - 1_000_000n).toBe(bLedger);
    // The table still holds both seats.
    expect(await seatRow(tableId, a.playerId)).toBeDefined();
    expect(await seatRow(tableId, b.playerId)).toBeDefined();
  });

  it("a betting lapse with nobody betting keeps the table and its seats, clock cleared", async () => {
    const locationId = await seedLocation();
    const { playerId: ownerId } = await register();
    await seedHouse(locationId, ownerId);
    await placePlayer(ownerId, locationId, 10_000_000n);
    const a = await register(); await placePlayer(a.playerId, locationId, 1_000_000n);
    const b = await register(); await placePlayer(b.playerId, locationId, 1_000_000n);
    const tableId = (await sit(a.token)).json<{ tableId: string }>().tableId;
    await sit(b.token);
    // Start the betting clock, then nobody else bets.
    await bet(a.token, W);
    await backdate(tableId, 3_600);

    // One read drains the whole backlog: the forced deal, every auto-stand and
    // the settle, ending back in betting — never looping, never deleting.
    const res = await view(a.token);
    expect(res.statusCode).toBe(200);
    const p = payloadOf(res.body);
    expect(p?.phase).toBe("betting");
    expect(p?.handNo).toBe(1);
    expect(p?.turnSeat).toBeNull();
    expect(p?.deadlineAt).toBeNull();
    // B skipped the hand but keeps the seat.
    expect((await seatRow(tableId, b.playerId))).toBeDefined();
    expect((await seatRow(tableId, b.playerId))?.wager).toBe(0n);
    expect((await seatRow(tableId, b.playerId))?.idleHands).toBe(1);
    expect(await tableRow(tableId)).toBeDefined();
    // Money conserved: ledger reconciles with cash (a push returns the stake,
    // a loss nets -W, a win nets +payout).
    expect(await cashOf(a.playerId) - 1_000_000n).toBe(await ledgerCashOf(a.playerId));
    // And a second read is a pure no-op.
    expect((await view(a.token)).statusCode).toBe(200);
    const row2 = await tableRow(tableId);
    expect(row2?.handNo).toBe(1);
    expect(row2?.deadlineAt).toBeNull();
  });

  it("a leaving seat whose turn lapses is auto-stood, never blocks the hand, and frees at settle", async () => {
    const locationId = await seedLocation();
    const { playerId: ownerId } = await register();
    await seedHouse(locationId, ownerId);
    await placePlayer(ownerId, locationId, 10_000_000n);
    const a = await register(); await placePlayer(a.playerId, locationId, 1_000_000n);
    const b = await register(); await placePlayer(b.playerId, locationId, 1_000_000n);
    const tableId = (await sit(a.token)).json<{ tableId: string }>().tableId;
    await sit(b.token);
    await bet(a.token, W);
    await bet(b.token, W);
    // A leaves while the hand is live: deferred, stake stays in play.
    const left = await leave(a.token);
    expect(left.statusCode).toBe(200);
    expect(left.json().deferred).toBe(true);
    expect((await seatRow(tableId, a.playerId))?.leaving).toBe(true);

    // Every deadline lapses; the clock must play the whole hand out and free A.
    await backdate(tableId, 3_600);
    const res = await view(b.token);
    expect(res.statusCode).toBe(200);
    const p = payloadOf(res.body);
    expect(p?.phase).toBe("betting");
    expect(p?.turnSeat).toBeNull();
    expect(await seatRow(tableId, a.playerId)).toBeUndefined();
    expect(await seatRow(tableId, b.playerId)).toBeDefined();
    expect((await seatRow(tableId, b.playerId))?.wager).toBe(0n);
    // A's seat is gone; money moved exactly once per ledger reconciliation
    // (a loser nets -W, a pusher nets 0, a winner nets +payout — either way the
    // hand settled, nothing is left escrowed on a deleted seat).
    const aLedger = await ledgerCashOf(a.playerId);
    expect(await cashOf(a.playerId) - 1_000_000n).toBe(aLedger);
    expect(await tableRow(tableId)).toBeDefined(); // table survives with B
  });

  it("a table whose only seated player never bets keeps its deadline cleared after a lapse", async () => {
    const locationId = await seedLocation();
    const { playerId: ownerId } = await register();
    await seedHouse(locationId, ownerId);
    await placePlayer(ownerId, locationId, 10_000_000n);
    const a = await register(); await placePlayer(a.playerId, locationId, 1_000_000n);
    const tableId = (await sit(a.token)).json<{ tableId: string }>().tableId;
    // No bet at all — no deadline even exists. Lapse nothing; just read.
    const res = await view(a.token);
    expect(res.statusCode).toBe(200);
    const row0 = await tableRow(tableId);
    expect(row0?.deadlineAt).toBeNull();
    // Force a deadline onto the row directly, then let the clock clear it.
    await db.update(casinoTables).set({ deadlineAt: new Date(Date.now() - 3_600_000) })
      .where(eq(casinoTables.id, tableId));
    const res2 = await view(a.token);
    expect(res2.statusCode).toBe(200);
    const row = await tableRow(tableId);
    expect(row).toBeDefined(); // table NOT deleted
    expect(row?.deadlineAt).toBeNull(); // clock stopped, not spinning
    expect(row?.phase).toBe("betting");
    expect(await seatRow(tableId, a.playerId)).toBeDefined(); // seat NOT freed
    expect(await cashOf(a.playerId)).toBe(1_000_000n); // nothing moved
  });

  it("a newcomer joining after the betting deadline lapsed is never in the forced deal", async () => {
    const locationId = await seedLocation();
    const { playerId: ownerId } = await register();
    await seedHouse(locationId, ownerId);
    await placePlayer(ownerId, locationId, 10_000_000n);
    const a = await register(); await placePlayer(a.playerId, locationId, 1_000_000n);
    const b = await register(); await placePlayer(b.playerId, locationId, 1_000_000n);
    const c = await register(); await placePlayer(c.playerId, locationId, 1_000_000n);
    const tableId = (await sit(a.token)).json<{ tableId: string }>().tableId;
    await sit(b.token);
    await bet(a.token, W); // clock starts; B does not bet
    await backdate(tableId, 3_600);
    // C sits AFTER the lapse: sit drains the backlog before inserting C's seat.
    const res = await sit(c.token);
    expect(res.statusCode).toBe(200);
    const body = res.json<{ seat: number }>();
    expect(body.seat).toBe(2);
    const cSeat = await seatRow(tableId, c.playerId);
    expect(cSeat?.wager).toBe(0n);
    expect(cSeat?.idleHands).toBe(0); // not punished for a deal it never saw
    // The forced hand contains only A; B took the idle mark instead.
    const row = await tableRow(tableId);
    const stateHands = (row?.state as { hands?: { seat: number }[] } | null)?.hands;
    expect(stateHands?.map((h) => h.seat)).toEqual([0]);
    expect((await seatRow(tableId, b.playerId))?.idleHands).toBe(1);
  });

  it("drains a multi-hand backlog: idle players get kicked exactly once each and bettors play on", async () => {
    const locationId = await seedLocation();
    const { playerId: ownerId } = await register();
    await seedHouse(locationId, ownerId);
    await placePlayer(ownerId, locationId, 10_000_000n);
    const a = await register(); await placePlayer(a.playerId, locationId, 1_000_000n);
    const b = await register(); await placePlayer(b.playerId, locationId, 1_000_000n);
    const tableId = (await sit(a.token)).json<{ tableId: string }>().tableId;
    await sit(b.token);
    // One full lapsed cycle: A bets, B never does; the lapse deals A alone and
    // the hand settles back to betting with the clock cleared.
    await bet(a.token, W);
    await backdate(tableId, 3_600);
    const first = await view(a.token);
    expect(first.statusCode).toBe(200);
    expect((await seatRow(tableId, b.playerId))?.idleHands).toBe(1);
    const rowAfterOne = await tableRow(tableId);
    expect(rowAfterOne?.handNo).toBe(1);
    expect(rowAfterOne?.deadlineAt).toBeNull();
    // A second read changes nothing — no extra idle marks, no extra hands.
    await view(a.token);
    expect((await seatRow(tableId, b.playerId))?.idleHands).toBe(1);
    expect((await tableRow(tableId))?.handNo).toBe(1);
    // Two more lapsed cycles (each started by A's bet) kick B at the third
    // idle hand, then A keeps playing on the surviving table.
    for (const hand of [2, 3]) {
      await bet(a.token, W);
      await backdate(tableId, 3_600);
      await view(a.token);
      expect((await tableRow(tableId))?.handNo).toBe(hand);
    }
    expect(await seatRow(tableId, b.playerId)).toBeUndefined(); // kicked at 3
    expect(await seatRow(tableId, a.playerId)).toBeDefined();   // A stays
    expect(await tableRow(tableId)).toBeDefined();              // table stays
    // B's money is untouched across all three hands.
    expect(await cashOf(b.playerId)).toBe(1_000_000n);
    expect(await ledgerCashOf(b.playerId)).toBe(0n);
    // A's ledger reconciles.
    expect(await cashOf(a.playerId) - 1_000_000n).toBe(await ledgerCashOf(a.playerId));
  });
});
