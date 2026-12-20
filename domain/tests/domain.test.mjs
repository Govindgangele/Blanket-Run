import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { candidates, plan, preview } from "../index.ts";

const boards = JSON.parse(readFileSync(new URL("../../fixtures/boards.json", import.meta.url)));
const examples = JSON.parse(readFileSync(new URL("../../fixtures/previews.json", import.meta.url)));
const NOW = boards.waiting.serverTime;
const DEADLINE = boards.waiting.orders[0].receiveBy;
const LABEL = "BR-101";
const FRACTIONAL_NOW = "2026-12-20T12:00:00.123Z";
const deadlineCases = [
  ["2026-12-20T12:00:00.124Z", true],
  ["2026-12-20T12:00:00.1235Z", true],
  ["2026-12-20T12:00:00.1230Z", false],
  ["2026-12-20T12:00:00.123Z", false],
  ["2026-12-20T12:00:00.122Z", false],
];

const warehouse = { sub: "warehouse", role: "WAREHOUSE", version: 1, enabled: true };
const north = { sub: "north", siteId: "NORTH", role: "SHELTER", version: 1, enabled: true };
const river = { ...north, sub: "river", siteId: "RIVER" };
const driver = { ...warehouse, sub: "V01", role: "VOLUNTEER" };
const otherDriver = { ...driver, sub: "V02" };
const system = { ...warehouse, sub: "SYSTEM", role: "SYSTEM" };
const ids = { eventId: "event-for-test", orderId: "NEW", tripIds: { N: LABEL, R: "BR-102" } };

function snapshot(scene = "waiting") {
  const board = structuredClone(boards[scene]);
  return {
    wh: board.wh,
    orders: Object.fromEntries(board.orders.map((order) => [order.id, order])),
    trips: Object.fromEntries(board.trips.map((card) => {
      const { id, orderId, destinationId, quantity, state, version, routeRevision,
        ackRouteRevision, driverRef, expiresAt, issue } = card;
      return [id, {
        id, orderId, destinationId, quantity, state, version, routeRevision, ackRouteRevision,
        ...(driverRef && { driver: driverRef }), ...(expiresAt && { expiresAt }), ...(issue && { issue }),
      }];
    })),
    active: Object.fromEntries(board.orders.filter(({ status }) => ["ASSIGNED", "WAITING"].includes(status))
      .map(({ siteId, id }) => [siteId, { orderId: id, version: 1 }])),
    slots: Object.fromEntries(board.trips.filter(({ driverRef }) => driverRef)
      .map(({ driverRef, id }) => [driverRef, { tripId: id, version: 1 }])),
  };
}

function addWaiting(state, id, options = {}) {
  const order = { ...state.orders.R, id, siteId: id, ...options };
  state.orders[id] = order;
  state.wh.waitingIds.push(id);
  state.active[order.siteId] = { orderId: id, version: 1 };
}

function frozen(value) {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    Object.values(value).forEach(frozen);
    Object.freeze(value);
  }
  return value;
}

function command(state, actor, op, body, { now = NOW, orderId, tripId, generated = ids } = {}) {
  const input = frozen({ state, actor, now, ids: generated, command: { op, body, orderId, tripId } });
  const first = plan(input);
  assert.deepEqual(plan(input), first, "a plan must be deterministic and its input may be frozen");
  return first;
}

function reject(decision, code, status = 409) {
  assert.equal(decision.ok, false);
  assert.equal(decision.status, status);
  assert.equal(decision.error.code, code);
  assert.equal(decision.error.retryable, status >= 500);
  assert.equal("changes" in decision || "event" in decision, false);
}

function conservation(state) {
  const { onHand, reserved, out, delivered, net, waitingIds } = state.wh;
  assert.ok(reserved >= 0 && reserved <= onHand);
  assert.equal(onHand + out + delivered, net);
  const trips = Object.values(state.trips);
  for (const [counter, states] of [
    [reserved, ["RESERVED", "CLAIMED"]], [out, ["IN_TRANSIT", "REVIEW", "RETURNING"]], [delivered, ["DELIVERED"]],
  ]) {
    assert.equal(trips.filter(({ state }) => states.includes(state)).reduce((sum, trip) => sum + trip.quantity, 0), counter);
  }
  const openOrders = Object.values(state.orders).filter(({ status }) => status === "WAITING" || status === "ASSIGNED");
  assert.equal(Object.keys(state.active).length, openOrders.length);
  for (const order of openOrders) assert.equal(state.active[order.siteId]?.orderId, order.id);
  assert.deepEqual([...waitingIds].sort(), openOrders.filter(({ status }) => status === "WAITING").map(({ id }) => id).sort());
  const held = trips.filter(({ state }) => ["CLAIMED", "IN_TRANSIT", "REVIEW", "RETURNING"].includes(state));
  assert.equal(Object.keys(state.slots).length, held.length);
  for (const trip of held) assert.equal(state.slots[trip.driver]?.tripId, trip.id);
}

function apply(state, decision) {
  assert.equal(decision.ok, true, JSON.stringify(decision));
  const next = structuredClone(state);
  const groups = { ORDER: "orders", TRIP: "trips", ACTIVE: "active", SLOT: "slots" };
  assert.equal(new Set(decision.changes.map((change) => change.sk)).size, decision.changes.length);
  for (const change of decision.changes) {
    const [kind, key] = change.sk.split("#");
    const table = kind === "WH" ? next : next[groups[kind]];
    const rowKey = kind === "WH" ? "wh" : key;
    const before = table[rowKey];
    if (change.kind === "create") {
      assert.equal(before, undefined);
      assert.equal(change.item.version, 1);
    } else {
      assert.equal(change.expectedVersion, before.version);
      for (const [field, value] of Object.entries(change.match ?? {})) assert.equal(before[field], value);
      if (change.kind === "replace") assert.equal(change.item.version, before.version + 1);
    }
    if (change.kind === "create" || change.kind === "replace") {
      table[rowKey] = Object.fromEntries(Object.entries(change.item).filter(([, value]) => value !== undefined));
    }
    if (change.kind === "delete") delete table[rowKey];
  }
  for (const field of ["onHand", "reserved", "out", "delivered", "net"]) {
    assert.equal(decision.event.balances[field], next.wh[field]);
    assert.equal(decision.event.deltas[field], next.wh[field] - state.wh[field]);
  }
  assert.equal(decision.result.eventId, decision.event.eventId);
  conservation(next);
  return next;
}

function tripAction(state, actor, op, body = {}, now = NOW) {
  const trip = state.trips[LABEL];
  return command(state, actor, op, {
    expectedVersion: trip.version, expectedRouteRevision: trip.routeRevision, ...body,
  }, { now, tripId: LABEL });
}

function count(countedQuantity = 20) {
  return { label: LABEL, countedQuantity };
}

test("preview reproduces the two-shelter example at insufficient, exact and ample stock", () => {
  for (const [stock, winners] of [[10, []], [20, ["N"]], [40, ["N", "R"]]]) {
    const state = snapshot();
    state.wh.onHand = state.wh.net = stock;
    assert.deepEqual(preview(frozen(state), NOW).winners, winners);
  }
  const { expectedVersion, validUntil, winners, skipped, remainingAvailable } = preview(snapshot(), NOW);
  assert.deepEqual({ expectedVersion, validUntil, winners, remainingAvailable }, {
    expectedVersion: examples.waiting.expectedVersion, validUntil: examples.waiting.validUntil,
    winners: examples.waiting.winners, remainingAvailable: examples.waiting.remainingAvailable,
  });
  assert.deepEqual(skipped.map(({ orderId }) => orderId), ["R"]);
  assert.match(skipped[0].reason, /20 short/);
});

test("ranking skips large requests, ignores non-listed rows and works with reordered inputs", () => {
  const state = snapshot();
  state.wh = { ...state.wh, onHand: 100, net: 100, waitingIds: [] };
  state.orders = { R: { ...state.orders.R } };
  state.active = {};
  addWaiting(state, "A", { quantity: 50 });
  addWaiting(state, "B", { quantity: 40 });
  addWaiting(state, "C", { quantity: 60, urgency: "URGENT", reason: "Shortage" });
  const first = preview(state, NOW);
  assert.deepEqual(first.winners, ["C", "B"]);
  assert.deepEqual(first.skipped.map(({ orderId }) => orderId), ["A"]);
  assert.equal(first.remainingAvailable, 0);
  state.wh.waitingIds.reverse();
  state.orders = Object.fromEntries(Object.entries(state.orders).reverse());
  assert.deepEqual(preview(state, NOW), first);
});

test("ranking uses cutoff, queue time and binary ID, including submillisecond instants", () => {
  const state = snapshot();
  state.wh.onHand = state.wh.net = 200;
  state.orders.N.urgency = "STANDARD";
  assert.deepEqual(preview(state, NOW).winners, ["R", "N"]);
  state.orders.N.queuedAt = state.orders.R.queuedAt;
  assert.deepEqual(preview(state, NOW).winners, ["N", "R"]);
  state.orders.N.receiveBy = "2026-12-19T12:02:10.123456Z";
  state.orders.R.receiveBy = "2026-12-19T12:02:10.123450Z";
  const p = preview(state, NOW);
  assert.deepEqual(p.winners, ["R", "N"]);
  assert.equal(p.validUntil, "2026-12-19T12:02:10.12345Z");
  assert.deepEqual(preview(state, state.orders.R.receiveBy).winners, ["N"]);
  assert.deepEqual(preview(state, state.orders.N.receiveBy).winners, []);
  state.orders.N.receiveBy = "2026-12-19T12:02:10.12345000Z";
  assert.deepEqual(preview(state, NOW).winners, ["N", "R"]);
});

test("allocation and candidate reads fail closed on invalid queue and missing custody rows", () => {
  for (const breakState of [
    (state) => { delete state.orders.R; },
    (state) => { state.orders.R.id = "different"; },
    (state) => { state.wh.waitingIds.push("R"); },
    (state) => { state.orders.N.reason = " "; },
    (state) => { state.orders.R.status = "CANCELED"; },
    (state) => { state.active.RIVER.orderId = "different"; },
  ]) {
    const state = snapshot();
    breakState(state);
    assert.throws(() => preview(state, NOW), { code: "INVALID_QUEUE" });
    if (state.wh.waitingIds.length === 2) {
      reject(command(state, warehouse, "allocate", examples.waiting), "INVALID_QUEUE", 503);
    }
  }
  const review = snapshot("review");
  delete review.slots.V01;
  assert.throws(() => candidates(review, LABEL, boards.review.serverTime), { code: "INVALID_SNAPSHOT" });
  reject(tripAction(review, warehouse, "start-return", { reason: "No alternate" }), "INVALID_SNAPSHOT", 503);
});

test("stock validates signed corrections, safe integer arithmetic and available units", () => {
  const intake = { kind: "INTAKE", reference: "donation-1", delta: 20, reason: "Donation", expectedVersion: 2 };
  const state = snapshot("reserved");
  const decision = command(state, warehouse, "stock", intake);
  assert.equal(decision.event.reference, intake.reference);
  assert.deepEqual(decision.changes.map(({ sk }) => sk), ["WH"]);
  const stocked = apply(state, decision);
  assert.equal(stocked.wh.onHand, 40);
  assert.equal(stocked.wh.net, 40);
  reject(command(state, warehouse, "stock", { ...intake, delta: -1 }), "INVALID_INTAKE", 400);
  reject(command(state, warehouse, "stock", { ...intake, delta: 0 }), "INVALID_FIELDS", 400);
  reject(command(state, warehouse, "stock", { ...intake, delta: Number.MAX_SAFE_INTEGER }), "INVALID_FIELDS", 400);
  reject(command(state, warehouse, "stock", { ...intake, kind: "CORRECTION", delta: -1 }), "INSUFFICIENT_STOCK");
  const reduced = apply(stocked, command(stocked, warehouse, "stock", {
    ...intake, expectedVersion: 3, reference: "correction-1", kind: "CORRECTION", delta: -20,
  }));
  assert.equal(reduced.wh.onHand, reduced.wh.reserved);
});

test("order create validates bounds, calendar, urgency, membership and one active lock", () => {
  const state = snapshot();
  const actor = { ...north, siteId: "MILL" };
  const valid = { quantity: 50, receiveBy: DEADLINE, urgency: "STANDARD" };
  for (const units of [0, 501, 1.5, "20"]) {
    reject(command(state, actor, "createOrder", { ...valid, quantity: units }), "INVALID_FIELDS", 400);
  }
  for (const receiveBy of [NOW, "2027-02-30T12:00:00Z", "2027-03-01T12:00:00+00:00"]) {
    reject(command(state, actor, "createOrder", { ...valid, receiveBy }), "INVALID_DEADLINE", 400);
  }
  reject(command(state, actor, "createOrder", { ...valid, urgency: "URGENT" }), "INVALID_REASON", 400);
  reject(command(state, north, "createOrder", valid), "ACTIVE_ORDER");
  reject(command(state, { ...actor, enabled: false }, "createOrder", valid), "FORBIDDEN", 403);
  const created = command(state, actor, "createOrder", valid);
  assert.equal(created.status, 201);
  const next = apply(state, created);
  assert.equal(next.active.MILL.orderId, ids.orderId);
  assert.equal(next.orders.NEW.queuedAt, NOW);
  reject(command(next, actor, "createOrder", valid), "ACTIVE_ORDER");
});

test("edits keep cutoff-only queue age and bump the warehouse version", () => {
  const state = snapshot();
  const body = { expectedVersion: 1, quantity: 20, urgency: "STANDARD", receiveBy: "2026-12-19T17:00:00Z" };
  const next = apply(state, command(state, river, "editOrder", body, { orderId: "R" }));
  assert.equal(next.orders.R.queuedAt, state.orders.R.queuedAt);
  assert.equal(next.wh.version, state.wh.version + 1);
  const changed = apply(next, command(next, river, "editOrder", {
    ...body, quantity: 30, expectedVersion: 2,
  }, { orderId: "R" }));
  assert.equal(changed.orders.R.queuedAt, NOW);
  const urgent = apply(changed, command(changed, river, "editOrder", {
    ...body, quantity: 30, expectedVersion: 3, urgency: "URGENT", reason: "No bedding",
  }, { orderId: "R", now: "2026-12-19T12:03:00Z" }));
  assert.equal(urgent.orders.R.queuedAt, "2026-12-19T12:03:00Z");
  reject(command(state, north, "editOrder", body, { orderId: "R" }), "NOT_FOUND", 404);
});

test("allocation requires the exact ordered preview, usable deadline, unique generated IDs and running dispatch", () => {
  const state = snapshot();
  const p = preview(state, NOW);
  const allocate = (body, now) => command(state, warehouse, "allocate", body, { now });
  reject(allocate({ ...p, expectedVersion: 0 }), "QUEUE_CHANGED");
  reject(allocate({ ...p, winners: ["R"] }), "QUEUE_CHANGED");
  reject(allocate({ ...p, winners: [] }), "INVALID_FIELDS", 400);
  reject(allocate({ ...p, validUntil: "2026-12-19T12:02:31Z" }), "QUEUE_CHANGED");
  reject(allocate(p, p.validUntil), "QUEUE_CHANGED");
  const paused = apply(state, command(state, warehouse, "pause", { expectedVersion: 1, paused: true, reason: "Audit" }));
  reject(command(paused, warehouse, "allocate", p), "PAUSED");
  const enough = snapshot();
  enough.wh.onHand = enough.wh.net = 40;
  const two = preview(enough, NOW);
  reject(command(enough, warehouse, "allocate", two, { generated: {
    ...ids, tripIds: { N: LABEL, R: LABEL },
  } }), "INVALID_SNAPSHOT", 503);
  const decision = command(enough, warehouse, "allocate", two);
  const next = apply(enough, decision);
  assert.equal(decision.changes.length, 5);
  assert.deepEqual(decision.result.tripIds, ids.tripIds);
  assert.deepEqual(decision.event.allocations.map(({ orderId }) => orderId), ["N", "R"]);
  assert.equal(next.wh.reserved, 40);
  reject(command(next, warehouse, "allocate", two), "QUEUE_CHANGED");
  const edited = apply(state, command(state, river, "editOrder", {
    expectedVersion: 1, quantity: 25, urgency: "STANDARD", receiveBy: DEADLINE,
  }, { orderId: "R" }));
  reject(command(edited, warehouse, "allocate", p), "QUEUE_CHANGED");
});

test("a full 20-order allocation fits the transaction budget and uses distinct rows", () => {
  const state = snapshot();
  const seed = state.orders.R;
  state.wh = { ...state.wh, onHand: 400, net: 400, waitingIds: [] };
  state.orders = { R: seed };
  state.active = {};
  for (let number = 1; number <= 20; number++) addWaiting(state, "O" + number);
  delete state.orders.R;
  const p = preview(state, NOW);
  assert.equal(p.winners.length, 20);
  const generated = { ...ids, tripIds: Object.fromEntries(p.winners.map((id) => [id, "TRIP-" + id])) };
  const decision = command(state, warehouse, "allocate", p, { generated });
  assert.equal(decision.changes.length, 41);
  assert.equal(apply(state, decision).wh.reserved, 400);
});

test("the allocation event records why each winning order ranked where it did", () => {
  const state = snapshot();
  const p = preview(state, NOW);
  const decision = command(state, warehouse, "allocate", p);
  const winner = state.orders.N;
  assert.deepEqual(decision.event.allocations, [{
    orderId: winner.id, tripId: LABEL, quantity: winner.quantity,
    urgency: winner.urgency, reason: winner.reason, receiveBy: winner.receiveBy, queuedAt: winner.queuedAt,
  }]);
  assert.deepEqual(decision.event.skipped, p.skipped);
  assert.equal(decision.event.remainingAvailable, p.remainingAvailable);
});

test("complete BR-101 sequence reproduces all eight ledger and trip snapshots", () => {
  let state = snapshot();
  conservation(state);
  const p = preview(state, NOW);
  const steps = [
    ["reserved", (now) => command(state, warehouse, "allocate", p, { now })],
    ["claimed", (now) => tripAction(state, driver, "claim", {}, now)],
    ["picked", (now) => tripAction(state, warehouse, "pickup", { label: LABEL, driverRef: driver.sub }, now)],
    ["review", (now) => tripAction(state, north, "report", { reason: boards.review.trips[0].issue }, now)],
    ["rerouted", (now) => tripAction(state, warehouse, "reroute", {
      orderId: "R", queueVersion: state.wh.version, reason: "River confirmed capacity",
    }, now)],
    ["acknowledged", (now) => tripAction(state, driver, "acknowledge", {}, now)],
    ["delivered", (now) => tripAction(state, river, "receive", count(), now)],
  ];
  for (const [scene, action] of steps) {
    const now = boards[scene].serverTime;
    const decision = action(now);
    state = apply(state, decision);
    const expected = snapshot(scene);
    if (scene === "delivered") {
      // The public projection hides the driver once the slot has been removed.
      expected.trips[LABEL].driver = driver.sub;
    }
    assert.deepEqual(state, expected);
    if (scene === "review") assert.deepEqual(candidates(state, LABEL, now), examples.review.orderIds);
  }
  reject(tripAction(state, river, "receive", count()), "WRONG_STATE");
});

test("claim requires a free slot, a live cutoff and dispatch running", () => {
  for (const [modify, code] of [
    [(state) => { state.wh.paused = true; }, "PAUSED"],
    [(state) => { state.orders.N.receiveBy = NOW; }, "EXPIRED"],
    [(state) => { state.slots.V01 = { tripId: "different", version: 1 }; }, "TAKEN"],
  ]) {
    const state = snapshot("reserved");
    modify(state);
    reject(tripAction(state, driver, "claim"), code);
  }
  reject(tripAction(snapshot("claimed"), otherDriver, "claim"), "TAKEN");
  const state = snapshot("reserved");
  state.orders.N.receiveBy = "2026-12-19T12:05:00Z";
  const decision = tripAction(state, driver, "claim");
  assert.equal(decision.result.expiresAt, state.orders.N.receiveBy);
  assert.equal(apply(state, decision).wh.reserved, 20);
});

test("a mathematically balanced ledger must still cover the linked trip's stock", () => {
  const reserved = snapshot("reserved");
  reserved.wh.reserved = 19;
  reject(tripAction(reserved, driver, "claim"), "INVALID_SNAPSHOT", 503);

  const review = snapshot("review");
  review.wh.out = 19;
  review.wh.onHand = 1;
  assert.throws(() => candidates(review, LABEL, boards.review.serverTime), { code: "INVALID_SNAPSHOT" });
  reject(tripAction(review, warehouse, "reroute", {
    orderId: "R", queueVersion: review.wh.version, reason: "River confirmed capacity",
  }), "INVALID_SNAPSHOT", 503);
  reject(tripAction(review, warehouse, "start-return", { reason: "No alternate" }), "INVALID_SNAPSHOT", 503);
});

test("unclaim and claim expiry keep the reservation, and a stale timer cannot clear a new owner", () => {
  const state = snapshot("claimed");
  const expiry = state.trips[LABEL].expiresAt;
  reject(tripAction(state, system, "expireClaim"), "WRONG_STATE");
  reject(tripAction(state, otherDriver, "unclaim"), "NOT_FOUND", 404);
  for (const decision of [tripAction(state, driver, "unclaim"), tripAction(state, system, "expireClaim", {}, expiry)]) {
    const reopened = apply(state, decision);
    assert.equal(reopened.trips[LABEL].state, "RESERVED");
    assert.equal(reopened.wh.reserved, 20);
    const next = apply(reopened, tripAction(reopened, otherDriver, "claim", {}, expiry));
    reject(tripAction(next, system, "expireClaim", { expectedVersion: 2 }, expiry), "WRONG_STATE");
    assert.equal(next.slots.V02.tripId, LABEL);
  }
});

test("unclaim and claim expiry refuse a claimed trip with a post-pickup route", () => {
  const state = snapshot("claimed");
  state.trips[LABEL].routeRevision = 2;
  const expiry = state.trips[LABEL].expiresAt;
  reject(tripAction(state, driver, "unclaim"), "INVALID_SNAPSHOT", 503);
  reject(tripAction(state, system, "expireClaim", {}, expiry), "INVALID_SNAPSHOT", 503);
});

test("assigned expiry wins at the exact cutoff and worker requires both observed versions", () => {
  const state = snapshot("claimed");
  state.orders.N.receiveBy = state.trips[LABEL].expiresAt;
  const now = state.orders.N.receiveBy;
  reject(tripAction(state, system, "expireClaim", {}, now), "EXPIRED");
  reject(tripAction(state, driver, "unclaim", {}, now), "EXPIRED");
  reject(tripAction(state, warehouse, "pickup", { label: LABEL, driverRef: driver.sub }, now), "EXPIRED");
  const expire = (expectedTripVersion) => command(state, system, "expireOrder", {
    expectedVersion: 2, expectedTripVersion,
  }, { now, orderId: "N" });
  reject(expire(1), "WRONG_STATE");
  const next = apply(state, expire(2));
  assert.equal(next.orders.N.status, "EXPIRED");
  assert.equal(next.trips[LABEL].state, "VOID");
  assert.equal(next.wh.reserved, 0);
  const waiting = snapshot();
  const expired = apply(waiting, command(waiting, system, "expireOrder", {
    expectedVersion: 1, expectedTripVersion: undefined,
  }, { now: DEADLINE, orderId: "R" }));
  assert.deepEqual(expired.wh.waitingIds, ["N"]);
});

test("pickup rejects late timers, pause, wrong labels, other drivers and mislinked slots", () => {
  const body = { label: LABEL, driverRef: driver.sub };
  const state = snapshot("claimed");
  reject(tripAction(state, warehouse, "pickup", body, state.trips[LABEL].expiresAt), "EXPIRED");
  reject(tripAction(state, warehouse, "pickup", { ...body, label: "other" }), "LABEL_MISMATCH", 400);
  reject(tripAction(state, warehouse, "pickup", { ...body, driverRef: otherDriver.sub }), "WRONG_STATE");
  const paused = apply(state, command(state, warehouse, "pause", { expectedVersion: 2, paused: true, reason: "Audit" }));
  reject(tripAction(paused, warehouse, "pickup", body), "PAUSED");
  const broken = snapshot("claimed");
  broken.slots.V01.tripId = "another-trip";
  reject(tripAction(broken, warehouse, "pickup", body), "INVALID_SNAPSHOT", 503);
});

test("cancellation and warehouse release void the trip and remove only the matching slot", () => {
  const state = snapshot("claimed");
  const cancel = (expectedTripVersion) => command(state, north, "cancelOrder", {
    expectedVersion: 2, expectedTripVersion, reason: "Capacity changed",
  }, { orderId: "N" });
  reject(cancel(undefined), "INVALID_FIELDS", 400);
  reject(cancel(1), "WRONG_STATE");
  const canceled = apply(state, cancel(2));
  assert.equal(canceled.orders.N.status, "CANCELED");
  assert.equal(canceled.trips[LABEL].state, "VOID");
  reject(tripAction(canceled, warehouse, "pickup", { label: LABEL, driverRef: driver.sub }), "WRONG_STATE");
  const released = apply(state, tripAction(state, warehouse, "release", { reason: "Requeue" }));
  assert.equal(released.orders.N.status, "WAITING");
  assert.equal(released.orders.N.queuedAt, state.orders.N.queuedAt);
  assert.equal(released.orders.N.tripId, undefined);
  assert.equal(released.wh.reserved, 0);
});

test("reroute ranks only exact eligible queue rows and rejects any lower or stale choice", () => {
  const state = snapshot("review");
  addWaiting(state, "URG", { quantity: 20, urgency: "URGENT", reason: "Shortage" });
  addWaiting(state, "ODD", { quantity: 21, urgency: "URGENT", reason: "Shortage" });
  addWaiting(state, "OLD", { quantity: 20, receiveBy: NOW, urgency: "URGENT", reason: "Shortage" });
  const now = boards.review.serverTime;
  assert.deepEqual(candidates(state, LABEL, now), ["URG", "R"]);
  const base = { orderId: "URG", queueVersion: state.wh.version, reason: "Shelter confirmed" };
  reject(tripAction(state, warehouse, "reroute", { ...base, orderId: "R" }, now), "QUEUE_CHANGED");
  reject(tripAction(state, warehouse, "reroute", { ...base, queueVersion: 2 }, now), "QUEUE_CHANGED");
  const next = apply(state, tripAction(state, warehouse, "reroute", base, now));
  assert.equal(next.wh.out, 20);
  assert.equal(next.trips[LABEL].orderId, "URG");
  assert.equal(next.trips[LABEL].driver, driver.sub);
});

test("receipt requires the new site, current acknowledged route, valid count and live cutoff", () => {
  const state = snapshot("rerouted");
  reject(tripAction(state, north, "receive", count()), "NOT_FOUND", 404);
  reject(tripAction(state, river, "receive", { ...count(), expectedRouteRevision: 1 }), "ROUTE_CHANGED");
  reject(tripAction(state, river, "receive", count()), "ACK_REQUIRED");
  reject(tripAction(state, otherDriver, "acknowledge"), "NOT_FOUND", 404);
  const next = apply(state, tripAction(state, driver, "acknowledge"));
  reject(tripAction(next, river, "receive", count(19)), "COUNT_MISMATCH");
  reject(tripAction(next, river, "receive", count(), DEADLINE), "EXPIRED");
  const done = apply(next, tripAction(next, river, "receive", count()));
  assert.equal(done.wh.delivered, 20);
  reject(tripAction(done, river, "receive", count()), "WRONG_STATE");
  reject(tripAction(done, river, "report", { reason: "Late report" }), "WRONG_STATE");
});

test("report and overdue review preserve custody, and resuming requires a fresh acknowledgment", () => {
  const state = snapshot("picked");
  const picked = boards.picked.serverTime;
  reject(tripAction(state, north, "receive", count(19), picked), "COUNT_MISMATCH");
  const review = apply(state, tripAction(state, driver, "report", { reason: "Count discrepancy" }, picked));
  reject(tripAction(review, north, "receive", count(), picked), "WRONG_STATE");
  reject(tripAction(review, warehouse, "resume", { reason: "Full count confirmed" }, DEADLINE), "EXPIRED");
  reject(tripAction(state, warehouse, "overdue", {}, DEADLINE), "FORBIDDEN", 403);
  reject(tripAction(state, system, "overdue", {}, picked), "WRONG_STATE");
  const overdue = apply(state, tripAction(state, system, "overdue", {}, DEADLINE));
  assert.equal(overdue.trips[LABEL].state, "REVIEW");
  const resumed = apply(review, tripAction(review, warehouse, "resume", {
    reason: "Full count confirmed and shelter agreed",
  }, picked));
  assert.equal(resumed.trips[LABEL].routeRevision, 2);
  reject(tripAction(resumed, north, "receive", count(), picked), "ACK_REQUIRED");
});

test("a return retains the load until an intact check-in and blocks open incidents", () => {
  const review = snapshot("review");
  const returning = apply(review, tripAction(review, warehouse, "start-return", { reason: "No alternate" }));
  assert.equal(returning.wh.out, 20);
  assert.equal(returning.orders.N.status, "CANCELED");
  assert.equal(returning.trips[LABEL].orderId, "N");
  reject(tripAction(returning, warehouse, "release", { reason: "Release" }), "WRONG_STATE");
  reject(tripAction(returning, warehouse, "confirm-return", count(19)), "COUNT_MISMATCH");
  reject(tripAction(returning, driver, "report", { reason: "Damaged" }), "FORBIDDEN", 403);
  const damaged = apply(returning, tripAction(returning, warehouse, "report", { reason: "One blanket damaged" }));
  reject(tripAction(damaged, warehouse, "confirm-return", count()), "WRONG_STATE");
  const paused = apply(returning, command(returning, warehouse, "pause", {
    expectedVersion: returning.wh.version, paused: true, reason: "Audit",
  }));
  const done = apply(paused, tripAction(paused, warehouse, "confirm-return", count(), DEADLINE));
  assert.equal(done.wh.onHand, 20);
  assert.equal(done.wh.net, 20);
  assert.equal(done.wh.out, 0);
  reject(tripAction(done, warehouse, "confirm-return", count()), "WRONG_STATE");
});

test("order creation and edits use the full receiving cutoff", () => {
  const later = "2026-12-20T13:00:00Z";
  const newShelter = { ...north, siteId: "MILL" };
  for (const [receiveBy, isOpen] of deadlineCases) {
    const state = snapshot();
    state.orders.R.receiveBy = later;
    const body = { quantity: 20, urgency: "STANDARD", receiveBy };
    const created = command(state, newShelter, "createOrder", body, { now: FRACTIONAL_NOW });
    const editOptions = { now: FRACTIONAL_NOW, orderId: "R" };
    const editBody = { ...body, expectedVersion: state.orders.R.version };
    const edited = command(state, river, "editOrder", editBody, editOptions);
    const existing = snapshot();
    existing.orders.R.receiveBy = receiveBy;
    const extended = command(existing, river, "editOrder", { ...editBody, receiveBy: later }, editOptions);
    if (isOpen) {
      assert.equal(apply(state, created).orders.NEW.receiveBy, receiveBy);
      assert.equal(apply(state, edited).orders.R.receiveBy, receiveBy);
      assert.equal(apply(existing, extended).orders.R.receiveBy, later);
    } else {
      reject(created, "INVALID_DEADLINE", 400);
      reject(edited, "INVALID_DEADLINE", 400);
      reject(extended, "EXPIRED");
    }
  }
});

test("allocation proposals remain valid until the full fractional instant", () => {
  for (const [receiveBy, isOpen] of deadlineCases) {
    const state = snapshot();
    state.orders.N.receiveBy = receiveBy;
    state.orders.R.receiveBy = "2026-12-20T13:00:00Z";
    const proposal = preview(state, "2026-12-20T12:00:00.121Z");
    assert.deepEqual(proposal.winners, ["N"]);
    const decision = command(state, warehouse, "allocate", proposal, { now: FRACTIONAL_NOW });
    if (isOpen) {
      assert.equal(proposal.validUntil, receiveBy);
      const next = apply(state, decision);
      assert.equal(next.wh.onHand - next.wh.reserved, proposal.remainingAvailable);
    } else {
      reject(decision, "QUEUE_CHANGED");
    }
  }
});

test("receiving and hold deadlines govern pre-pickup commands at full precision", () => {
  for (const [deadline, isOpen] of deadlineCases) {
    const reserved = snapshot("reserved");
    reserved.orders.N.receiveBy = deadline;
    const claim = tripAction(reserved, driver, "claim", {}, FRACTIONAL_NOW);
    const expiration = command(reserved, system, "expireOrder", {
      expectedVersion: reserved.orders.N.version, expectedTripVersion: reserved.trips[LABEL].version,
    }, { orderId: "N", now: FRACTIONAL_NOW });
    if (isOpen) {
      assert.equal(claim.result?.expiresAt, deadline);
      assert.deepEqual(apply(reserved, claim).wh, reserved.wh);
      reject(expiration, "WRONG_STATE");
    } else {
      reject(claim, "EXPIRED");
      assert.equal(apply(reserved, expiration).wh.reserved, 0);
    }

    const claimed = snapshot("claimed");
    claimed.orders.N.receiveBy = "2026-12-20T13:00:00Z";
    claimed.trips[LABEL].expiresAt = deadline;
    const pickup = tripAction(claimed, warehouse, "pickup", { label: LABEL, driverRef: driver.sub }, FRACTIONAL_NOW);
    const expireClaim = tripAction(claimed, system, "expireClaim", {}, FRACTIONAL_NOW);
    if (isOpen) {
      assert.equal(apply(claimed, pickup).wh.out, 20);
      reject(expireClaim, "WRONG_STATE");
    } else {
      reject(pickup, "EXPIRED");
      const reopened = apply(claimed, expireClaim);
      assert.deepEqual(reopened.wh, claimed.wh);
      assert.equal(reopened.trips[LABEL].state, "RESERVED");
    }
  }
});

test("delivery, routing and overdue commands agree at fractional receiving cutoffs", () => {
  for (const [receiveBy, isOpen] of deadlineCases) {
    const acknowledged = snapshot("acknowledged");
    acknowledged.orders.R.receiveBy = receiveBy;
    const delivery = tripAction(acknowledged, river, "receive", count(), FRACTIONAL_NOW);
    const overdue = tripAction(acknowledged, system, "overdue", {}, FRACTIONAL_NOW);

    const rerouted = snapshot("rerouted");
    rerouted.orders.R.receiveBy = receiveBy;
    const acknowledgment = tripAction(rerouted, driver, "acknowledge", {}, FRACTIONAL_NOW);

    const review = snapshot("review");
    review.orders.N.receiveBy = receiveBy;
    review.orders.R.receiveBy = receiveBy;
    assert.deepEqual(candidates(review, LABEL, FRACTIONAL_NOW), isOpen ? ["R"] : []);
    const resume = tripAction(review, warehouse, "resume", { reason: "Full count confirmed" }, FRACTIONAL_NOW);
    const reroute = tripAction(review, warehouse, "reroute", {
      orderId: "R", queueVersion: review.wh.version, reason: "River confirmed availability",
    }, FRACTIONAL_NOW);

    if (isOpen) {
      assert.equal(apply(acknowledged, delivery).wh.delivered, 20);
      reject(overdue, "WRONG_STATE");
      assert.deepEqual(apply(rerouted, acknowledgment).wh, rerouted.wh);
      assert.deepEqual(apply(review, resume).wh, review.wh);
      const redirected = apply(review, reroute);
      assert.equal(redirected.wh.out, review.wh.out);
      assert.equal(redirected.wh.reserved, review.wh.reserved);
    } else {
      reject(delivery, "EXPIRED");
      const next = apply(acknowledged, overdue);
      assert.equal(next.trips[LABEL].state, "REVIEW");
      assert.deepEqual(next.wh, acknowledged.wh);
      reject(acknowledgment, "EXPIRED");
      reject(resume, "EXPIRED");
      reject(reroute, "QUEUE_CHANGED");
    }
  }
});
