import type {
  Active, Change, Domain, Entity, Input, Order, Plan, Preview, Result,
  Slot, Snapshot, Trip, TripState, Warehouse,
} from "../shared/contract";

const QUEUE_LIMIT = 20;
const PREVIEW_MS = 30_000;
const HOLD_MS = 15 * 60_000;
const POLICY_VERSION = "4.0";

class RuleFailure extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

function requireRule(
  condition: unknown, status: number, code: string, message: string,
): asserts condition {
  if (!condition) throw new RuleFailure(status, code, message);
}

function conflict(condition: unknown, code = "WRONG_STATE", message = "Refresh the current record."): asserts condition {
  requireRule(condition, 409, code, message);
}

function field(condition: unknown, code = "INVALID_FIELDS", message = "A required field is invalid."): asserts condition {
  requireRule(condition, 400, code, message);
}

function consistent(condition: unknown, code = "INVALID_SNAPSHOT"): asserts condition {
  requireRule(condition, 503, code, "The warehouse records could not be verified.");
}

function row<T>(rows: Record<string, T>, key: string): T | undefined {
  return Object.hasOwn(rows, key) ? rows[key] : undefined;
}

function id(value: unknown): value is string {
  return typeof value === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(value);
}

function keyPart(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && !value.includes("#");
}

function nonnegative(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

function quantity(value: unknown): value is number {
  return nonnegative(value) && value >= 1 && value <= 500;
}

function reason(value: unknown): value is string {
  return typeof value === "string" && !!value.trim() && [...value].length <= 160;
}

// Keep fractional digits beyond milliseconds so cutoffs compare as UTC instants.
type Instant = { ms: number; remainder: string };

function instant(value: unknown): Instant | undefined {
  if (typeof value !== "string") return;
  const match = /^(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d)(?:\.(\d+))?Z$/.exec(value);
  if (!match) return;
  const second = Date.parse(match[1] + "Z");
  if (!Number.isFinite(second) || new Date(second).toISOString().slice(0, 19) !== match[1]) return;
  const fraction = match[2] ?? "";
  return {
    ms: second + Number(fraction.slice(0, 3).padEnd(3, "0")),
    remainder: fraction.slice(3).replace(/0+$/, ""),
  };
}

function storedTime(value: unknown, code = "INVALID_SNAPSHOT"): Instant {
  const parsed = instant(value);
  consistent(parsed, code);
  return parsed;
}

function binary(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function compare(a: Instant, b: Instant): number {
  return a.ms - b.ms || binary(a.remainder, b.remainder);
}

function after(now: Instant, duration: number): Instant {
  return { ...now, ms: now.ms + duration };
}

function utc(time: Instant): string {
  const iso = new Date(time.ms).toISOString();
  return time.remainder ? iso.slice(0, -1) + time.remainder + "Z" : iso.replace(".000Z", "Z");
}

function balances(wh: Warehouse) {
  const { onHand, reserved, out, delivered, net } = wh;
  return { onHand, reserved, out, delivered, net };
}

function balanced(wh: Warehouse): boolean {
  return Object.values(balances(wh)).every(nonnegative) &&
    wh.reserved <= wh.onHand && wh.net === wh.onHand + wh.out + wh.delivered;
}

function warehouse(wh: Warehouse): void {
  consistent(wh && nonnegative(wh.version) && typeof wh.paused === "boolean" && balanced(wh));
  consistent(Array.isArray(wh.waitingIds) && wh.waitingIds.length <= QUEUE_LIMIT &&
    wh.waitingIds.every(id) && new Set(wh.waitingIds).size === wh.waitingIds.length, "INVALID_QUEUE");
}

function activeFor(state: Snapshot, order: Order, code = "INVALID_SNAPSHOT"): Active {
  const active = row(state.active, order.siteId);
  consistent(active?.orderId === order.id && nonnegative(active.version), code);
  return active;
}

function ranked(state: Snapshot, now: Instant) {
  const sites = new Set<string>();
  return state.wh.waitingIds.map((orderId) => {
    const order = row(state.orders, orderId);
    consistent(order?.id === orderId && order.status === "WAITING" &&
      order.tripId === undefined && quantity(order.quantity) && nonnegative(order.version) &&
      keyPart(order.siteId) && !sites.has(order.siteId) &&
      (order.urgency === "STANDARD" || (order.urgency === "URGENT" && reason(order.reason))), "INVALID_QUEUE");
    sites.add(order.siteId);
    activeFor(state, order, "INVALID_QUEUE");
    return {
      order,
      cutoff: storedTime(order.receiveBy, "INVALID_QUEUE"),
      queued: storedTime(order.queuedAt, "INVALID_QUEUE"),
    };
  }).filter(({ cutoff }) => compare(cutoff, now) > 0)
    .sort((a, b) => Number(b.order.urgency === "URGENT") - Number(a.order.urgency === "URGENT") ||
      compare(a.cutoff, b.cutoff) || compare(a.queued, b.queued) || binary(a.order.id, b.order.id));
}

function proposal(state: Snapshot, now: Instant): Preview {
  let remainingAvailable = state.wh.onHand - state.wh.reserved;
  let deadline = after(now, PREVIEW_MS);
  const winners: string[] = [];
  const skipped: Preview["skipped"] = [];
  for (const { order, cutoff } of ranked(state, now)) {
    if (compare(cutoff, deadline) < 0) deadline = cutoff;
    if (order.quantity > remainingAvailable) {
      const shortage = order.quantity - remainingAvailable;
      skipped.push({ orderId: order.id, reason: `Only ${remainingAvailable} available (${shortage} short)` });
      continue;
    }
    winners.push(order.id);
    remainingAvailable -= order.quantity;
  }
  return { expectedVersion: state.wh.version, validUntil: utc(deadline), winners, skipped, remainingAvailable };
}

export const preview: Domain["preview"] = (state, now) => {
  warehouse(state.wh);
  return proposal(state, storedTime(now));
};

function tripFor(state: Snapshot, tripId: string): Trip {
  const trip = row(state.trips, tripId);
  requireRule(trip, 404, "NOT_FOUND", "Trip not found.");
  consistent(trip.id === tripId && quantity(trip.quantity) && nonnegative(trip.version) &&
    nonnegative(trip.routeRevision) && trip.routeRevision >= 1 &&
    nonnegative(trip.ackRouteRevision) && trip.ackRouteRevision <= trip.routeRevision);
  return trip;
}

function linkedOrder(state: Snapshot, trip: Trip, status: "ASSIGNED" | "CANCELED" = "ASSIGNED"): Order {
  const order = row(state.orders, trip.orderId);
  consistent(order?.id === trip.orderId && order.tripId === trip.id &&
    order.quantity === trip.quantity && order.siteId === trip.destinationId &&
    keyPart(order.siteId) && nonnegative(order.version) && order.status === status);
  const held = trip.state === "RESERVED" || trip.state === "CLAIMED" ? state.wh.reserved : state.wh.out;
  consistent(held >= trip.quantity);
  if (status === "ASSIGNED") {
    consistent(!state.wh.waitingIds.includes(order.id));
    activeFor(state, order);
  }
  return order;
}

function slotFor(state: Snapshot, trip: Trip): Slot {
  consistent(keyPart(trip.driver));
  const slot = row(state.slots, trip.driver);
  consistent(slot?.tripId === trip.id && nonnegative(slot.version));
  return slot;
}

function alternatives(state: Snapshot, trip: Trip, now: Instant): Order[] {
  return ranked(state, now).map(({ order }) => order)
    .filter((order) => order.quantity === trip.quantity &&
      order.id !== trip.orderId && order.siteId !== trip.destinationId);
}

export const candidates: Domain["candidates"] = (state, tripId, now) => {
  warehouse(state.wh);
  const trip = tripFor(state, tripId);
  conflict(trip.state === "REVIEW");
  linkedOrder(state, trip);
  slotFor(state, trip);
  return alternatives(state, trip, storedTime(now)).map((order) => order.id);
};

function create(sk: string, item: Entity): Change {
  return { kind: "create", sk, item };
}

function increment(version: number): number {
  consistent(nonnegative(version + 1));
  return version + 1;
}

function replace<T extends Entity>(sk: string, before: T, updates: Partial<T>): Change {
  return { kind: "replace", sk, expectedVersion: before.version, item: {
    ...before, ...updates, version: increment(before.version),
  } };
}

function guard(kind: "check" | "delete", sk: string, record: Entity, match?: Record<string, unknown>): Change {
  return { kind, sk, expectedVersion: record.version, match };
}

function version(value: unknown, expected: number, code = "WRONG_STATE"): void {
  field(nonnegative(value));
  conflict(value === expected, code);
}

function permitted(actor: Input["actor"], ...roles: Input["actor"]["role"][]): void {
  requireRule(roles.includes(actor.role), 403, "FORBIDDEN", "This role cannot perform the operation.");
}

function owner(condition: unknown): void {
  requireRule(condition, 404, "NOT_FOUND", "The record is unavailable to this account.");
}

function running(wh: Warehouse): void {
  conflict(!wh.paused, "PAUSED", "Dispatch is paused.");
}

function open(cutoff: Instant, now: Instant): void {
  conflict(compare(cutoff, now) > 0, "EXPIRED", "The deadline has passed.");
}

function activeGuard(state: Snapshot, order: Order, kind: "check" | "delete"): Change {
  return guard(kind, "ACTIVE#" + order.siteId, activeFor(state, order), { orderId: order.id });
}

function orderGuard(order: Order): Change {
  return guard("check", "ORDER#" + order.id, order, { status: order.status, tripId: order.tripId });
}

function slotGuard(state: Snapshot, trip: Trip, kind: "check" | "delete"): Change {
  return guard(kind, "SLOT#" + trip.driver, slotFor(state, trip), { tripId: trip.id });
}

type Decision = {
  changes: Change[];
  result: Pick<Result, "resourceId" | "version" | "state" | "tripIds" | "expiresAt">;
  event?: Record<string, unknown>;
  status?: 201;
};

function resource(entity: Order | Trip, changes: Change[], event?: Decision["event"]): Decision {
  return {
    changes, event,
    result: {
      resourceId: entity.id, version: increment(entity.version),
      state: "state" in entity ? entity.state : entity.status,
    },
  };
}

function stockOrPause(input: Input): Decision {
  const { command: { op, body }, state: { wh }, actor } = input;
  permitted(actor, "WAREHOUSE");
  version(body.expectedVersion, wh.version);
  field(reason(body.reason), "INVALID_REASON", "Enter a reason.");
  let update: Partial<Warehouse>;
  let event: Decision["event"];
  if (op === "pause") {
    field(typeof body.paused === "boolean");
    update = { paused: body.paused };
  } else {
    const { delta, kind, reference } = body;
    field(typeof delta === "number" && Number.isSafeInteger(delta) && delta !== 0 &&
      (kind === "INTAKE" || kind === "CORRECTION") && id(reference));
    field(kind !== "INTAKE" || delta > 0, "INVALID_INTAKE", "Intake must add stock.");
    update = { onHand: wh.onHand + delta, net: wh.net + delta };
    field(Number.isSafeInteger(update.onHand) && Number.isSafeInteger(update.net));
    conflict(update.onHand! >= wh.reserved, "INSUFFICIENT_STOCK", "The correction would consume reserved stock.");
    event = { kind, reference };
  }
  return {
    changes: [replace("WH", wh, update)],
    result: { resourceId: "WH", version: increment(wh.version) },
    event,
  };
}

function allocate(input: Input, now: Instant): Decision {
  const { actor, state, ids, command: { body } } = input;
  const { wh } = state;
  permitted(actor, "WAREHOUSE");
  running(wh);
  version(body.expectedVersion, wh.version, "QUEUE_CHANGED");
  const { winners, validUntil } = body;
  const deadline = instant(validUntil);
  field(Array.isArray(winners) && winners.length > 0 && winners.length <= QUEUE_LIMIT && winners.every(id) &&
    new Set(winners).size === winners.length && deadline);
  const current = proposal(state, now);
  conflict(winners.length === current.winners.length &&
    winners.every((winner, index) => winner === current.winners[index]) &&
    compare(deadline, now) > 0 && compare(deadline, storedTime(current.validUntil)) <= 0,
    "QUEUE_CHANGED", "Review a fresh allocation proposal.");
  const assigned = new Set(winners);
  const changes: Change[] = [replace("WH", wh, {
    reserved: wh.onHand - current.remainingAvailable,
    waitingIds: wh.waitingIds.filter((orderId) => !assigned.has(orderId)),
  })];
  const allocations = [];
  const generated = new Set<string>();
  for (const orderId of winners) {
    const order = row(state.orders, orderId)!;
    const tripId = row(ids.tripIds, orderId);
    consistent(id(tripId) && !row(state.trips, tripId) && !generated.has(tripId));
    generated.add(tripId);
    const trip: Trip = {
      id: tripId, orderId, destinationId: order.siteId, quantity: order.quantity,
      state: "RESERVED", version: 1, routeRevision: 1, ackRouteRevision: 0,
    };
    changes.push(replace("ORDER#" + orderId, order, { status: "ASSIGNED", tripId }));
    changes.push(create("TRIP#" + tripId, trip));
    const { quantity, urgency, reason, receiveBy, queuedAt } = order;
    allocations.push({
      orderId, tripId, quantity, urgency, receiveBy, queuedAt,
      ...(reason !== undefined && { reason }),
    });
  }
  return {
    changes,
    result: {
      resourceId: "WH", version: increment(wh.version),
      tripIds: Object.fromEntries(allocations.map(({ orderId, tripId }) => [orderId, tripId])),
    },
    event: { ...current, policyVersion: POLICY_VERSION, allocations },
  };
}

function orderFor(state: Snapshot, orderId: string | undefined): Order {
  field(id(orderId));
  const order = row(state.orders, orderId);
  requireRule(order, 404, "NOT_FOUND", "Order not found.");
  consistent(order.id === orderId && keyPart(order.siteId) && quantity(order.quantity) && nonnegative(order.version));
  return order;
}

function queueOrder(input: Input, now: Instant): Decision {
  const { actor, ids, state, command: { op, body, orderId } } = input;
  const { wh } = state;
  permitted(actor, "SHELTER");
  requireRule(keyPart(actor.siteId), 403, "FORBIDDEN", "A shelter membership is required.");
  const { quantity: units, urgency, receiveBy, reason: why } = body;
  const cutoff = instant(receiveBy);
  field(quantity(units) && (urgency === "STANDARD" || urgency === "URGENT"));
  field(cutoff && compare(cutoff, now) > 0, "INVALID_DEADLINE", "Enter a future UTC receiving deadline.");
  field(why === undefined ? urgency === "STANDARD" : reason(why), "INVALID_REASON", "Enter a valid reason for urgency.");
  const fields = { quantity: units, urgency, receiveBy: receiveBy as string, reason: why as string | undefined } as const;
  if (op === "createOrder") {
    conflict(!row(state.active, actor.siteId), "ACTIVE_ORDER", "This shelter already has an open order.");
    conflict(wh.waitingIds.length < QUEUE_LIMIT, "QUEUE_FULL", "The waiting queue is full.");
    consistent(id(ids.orderId) && !row(state.orders, ids.orderId) && !wh.waitingIds.includes(ids.orderId));
    const order: Order = {
      ...fields, id: ids.orderId, siteId: actor.siteId, status: "WAITING", queuedAt: input.now, version: 1,
    };
    return {
      status: 201,
      result: { resourceId: order.id, version: order.version, state: order.status },
      changes: [
        replace("WH", wh, { waitingIds: [...wh.waitingIds, order.id] }),
        create("ORDER#" + order.id, order),
        create("ACTIVE#" + order.siteId, { orderId: order.id, version: 1 }),
      ],
    };
  }
  const order = orderFor(state, orderId);
  owner(actor.siteId === order.siteId);
  version(body.expectedVersion, order.version);
  conflict(order.status === "WAITING");
  consistent(wh.waitingIds.includes(order.id) && order.tripId === undefined, "INVALID_QUEUE");
  open(storedTime(order.receiveBy), now);
  const queuedAt = units !== order.quantity || urgency !== order.urgency ? input.now : order.queuedAt;
  return resource(order, [
    replace("WH", wh, {}),
    replace("ORDER#" + order.id, order, { ...fields, queuedAt }),
    activeGuard(state, order, "check"),
  ]);
}

function prePickup(trip: Trip): void {
  conflict(trip.state === "RESERVED" || trip.state === "CLAIMED");
  consistent(trip.routeRevision === 1 && trip.ackRouteRevision === 0);
  if (trip.state === "RESERVED") consistent(trip.driver === undefined && trip.expiresAt === undefined);
}

function closeBeforePickup(input: Input, now: Instant, release?: { trip: Trip; order: Order }): Decision {
  const { actor, state, command: { op, body, orderId } } = input;
  const { wh } = state;
  const expiring = op === "expireOrder";
  permitted(actor, release ? "WAREHOUSE" : expiring ? "SYSTEM" : "SHELTER");
  if (!expiring) field(reason(body.reason), "INVALID_REASON", "Enter a reason.");
  const order = release?.order ?? orderFor(state, orderId);
  if (actor.role === "SHELTER") owner(actor.siteId === order.siteId);
  if (!release) version(body.expectedVersion, order.version);
  conflict(order.status === "WAITING" || order.status === "ASSIGNED");
  const cutoff = storedTime(order.receiveBy);
  if (expiring) conflict(compare(cutoff, now) <= 0, "WRONG_STATE", "The receiving deadline is still open.");
  else open(cutoff, now);

  const changes: Change[] = [];
  let reserved = wh.reserved;
  if (order.status === "WAITING") {
    consistent(wh.waitingIds.includes(order.id) && order.tripId === undefined, "INVALID_QUEUE");
  } else {
    consistent(id(order.tripId));
    const trip = release?.trip ?? row(state.trips, order.tripId);
    consistent(trip?.id === order.tripId);
    if (!release) {
      version(body.expectedTripVersion, trip.version);
    }
    prePickup(trip);
    if (!release) linkedOrder(state, trip);
    if (trip.state === "CLAIMED") {
      storedTime(trip.expiresAt);
      changes.push(slotGuard(state, trip, "delete"));
    }
    reserved -= trip.quantity;
    changes.push(replace("TRIP#" + trip.id, trip, {
      state: "VOID", driver: undefined, expiresAt: undefined,
    }));
  }
  const status = release ? "WAITING" : expiring ? "EXPIRED" : "CANCELED";
  if (release) conflict(wh.waitingIds.length < QUEUE_LIMIT, "QUEUE_FULL", "The waiting queue is full.");
  changes.push(
    replace("WH", wh, {
      reserved, waitingIds: release ? [...wh.waitingIds, order.id] : wh.waitingIds.filter((id) => id !== order.id),
    }),
    replace("ORDER#" + order.id, order, { status, tripId: undefined }),
    activeGuard(state, order, release ? "check" : "delete"),
  );
  return release ? resource({ ...release.trip, state: "VOID" }, changes) : resource({ ...order, status }, changes);
}

function tripCommand(input: Input, now: Instant): Decision {
  const { actor, state, command: { op, body, tripId } } = input;
  const { wh } = state;
  field(id(tripId));
  const trip = tripFor(state, tripId);
  if (actor.role === "SHELTER") owner(actor.siteId === trip.destinationId);
  if (actor.role === "VOLUNTEER" && op !== "claim") owner(actor.sub === trip.driver);
  if (op === "claim") {
    permitted(actor, "VOLUNTEER");
    conflict(trip.state === "RESERVED" && !row(state.slots, actor.sub), "TAKEN", "The trip or driver slot is taken.");
  }
  version(body.expectedVersion, trip.version, op === "claim" ? "TAKEN" : "WRONG_STATE");
  const order = linkedOrderForCommand(state, trip);
  const cutoff = storedTime(order.receiveBy);
  const orderCheck = orderGuard(order);
  const update = (updates: Partial<Trip>, extra: Change[], event?: Decision["event"]): Decision =>
    resource({ ...trip, ...updates }, [replace("TRIP#" + trip.id, trip, updates), ...extra], event);

  switch (op) {
    case "release":
      return closeBeforePickup(input, now, { trip, order });
    case "claim": {
      prePickup(trip);
      running(wh);
      open(cutoff, now);
      const limit = after(now, HOLD_MS);
      const expiresAt = utc(compare(cutoff, limit) <= 0 ? cutoff : limit);
      const decision = update({ state: "CLAIMED", driver: actor.sub, expiresAt }, [
        guard("check", "WH", wh, { paused: false }),
        orderCheck,
        create("SLOT#" + actor.sub, { tripId: trip.id, version: 1 }),
      ]);
      decision.result.expiresAt = expiresAt;
      return decision;
    }
    case "unclaim":
    case "expireClaim": {
      permitted(actor, op === "unclaim" ? "VOLUNTEER" : "SYSTEM");
      conflict(trip.state === "CLAIMED");
      prePickup(trip);
      open(cutoff, now);
      const expiry = storedTime(trip.expiresAt);
      if (op === "expireClaim") conflict(compare(expiry, now) <= 0);
      return update({ state: "RESERVED", driver: undefined, expiresAt: undefined }, [
        orderCheck, activeGuard(state, order, "check"), slotGuard(state, trip, "delete"),
      ]);
    }
    case "pickup": {
      permitted(actor, "WAREHOUSE");
      conflict(trip.state === "CLAIMED");
      prePickup(trip);
      running(wh);
      open(cutoff, now);
      open(storedTime(trip.expiresAt), now);
      const slot = slotGuard(state, trip, "check");
      field(body.label === trip.id, "LABEL_MISMATCH", "Match the physical label to the trip.");
      conflict(body.driverRef === trip.driver, "WRONG_STATE", "The selected driver does not hold this trip.");
      return update({ state: "IN_TRANSIT", ackRouteRevision: 1, expiresAt: undefined }, [
        replace("WH", wh, { onHand: wh.onHand - trip.quantity, reserved: wh.reserved - trip.quantity,
          out: wh.out + trip.quantity }),
        orderCheck, activeGuard(state, order, "check"), slot,
      ]);
    }
    default:
      return inCustody(input, now, trip, order, update);
  }
}

// Unknown or terminal states fail as conflicts before requiring a live order lock.
function linkedOrderForCommand(state: Snapshot, trip: Trip): Order {
  switch (trip.state) {
    case "RESERVED":
    case "CLAIMED":
    case "IN_TRANSIT":
    case "REVIEW":
      return linkedOrder(state, trip);
    case "RETURNING":
      return linkedOrder(state, trip, "CANCELED");
    default:
      throw new RuleFailure(409, "WRONG_STATE", "The trip is closed.");
  }
}

function inCustody(
  input: Input, now: Instant, trip: Trip, order: Order,
  update: (updates: Partial<Trip>, extra: Change[], event?: Decision["event"]) => Decision,
): Decision {
  const { actor, state, command: { op, body } } = input;
  const { wh } = state;
  const cutoff = storedTime(order.receiveBy);
  switch (op) {
    case "overdue": permitted(actor, "SYSTEM"); break;
    case "report": permitted(actor, "WAREHOUSE", "VOLUNTEER", "SHELTER"); break;
    case "acknowledge": permitted(actor, "VOLUNTEER"); break;
    case "receive": permitted(actor, "SHELTER"); break;
    default: permitted(actor, "WAREHOUSE");
  }
  version(body.expectedRouteRevision, trip.routeRevision, "ROUTE_CHANGED");
  conflict(trip.state === "IN_TRANSIT" || trip.state === "REVIEW" || trip.state === "RETURNING");
  const orderCheck = orderGuard(order);
  const slot = slotGuard(state, trip, "check");
  const checks = [orderCheck, slot];
  if (order.status === "ASSIGNED") checks.push(activeGuard(state, order, "check"));

  switch (op) {
    case "report":
    case "overdue": {
      if (trip.state === "RETURNING") permitted(actor, "WAREHOUSE");
      if (op === "report") {
        conflict(trip.state === "IN_TRANSIT" || trip.state === "RETURNING");
        field(reason(body.reason), "INVALID_REASON", "Enter the issue.");
      } else {
        conflict(trip.state === "IN_TRANSIT" && compare(cutoff, now) <= 0);
      }
      const issue = op === "overdue" ? "Receiving cutoff passed" : body.reason as string;
      const state: TripState = trip.state === "RETURNING" ? "RETURNING" : "REVIEW";
      return update({ state, issue }, checks, { reason: issue });
    }
    case "resume":
      conflict(trip.state === "REVIEW");
      open(cutoff, now);
      field(reason(body.reason), "INVALID_REASON", "Record the resolved count and shelter agreement.");
      return update({ state: "IN_TRANSIT", routeRevision: increment(trip.routeRevision), issue: undefined }, checks);
    case "reroute": {
      conflict(trip.state === "REVIEW");
      version(body.queueVersion, wh.version, "QUEUE_CHANGED");
      field(id(body.orderId) && reason(body.reason));
      const next = alternatives(state, trip, now)[0];
      conflict(next && next.id === body.orderId, "QUEUE_CHANGED", "Review the highest-ranked eligible shelter.");
      return update({
        state: "IN_TRANSIT", orderId: next.id, destinationId: next.siteId,
        routeRevision: increment(trip.routeRevision), issue: undefined,
      }, [
        replace("WH", wh, { waitingIds: wh.waitingIds.filter((id) => id !== next.id) }),
        replace("ORDER#" + order.id, order, { status: "CANCELED" }),
        activeGuard(state, order, "delete"),
        replace("ORDER#" + next.id, next, { status: "ASSIGNED", tripId: trip.id }),
        activeGuard(state, next, "check"),
        slot,
      ], { previousOrderId: order.id, previousDestinationId: trip.destinationId, policyVersion: POLICY_VERSION });
    }
    case "acknowledge":
      conflict(trip.state === "IN_TRANSIT");
      open(cutoff, now);
      conflict(trip.ackRouteRevision < trip.routeRevision);
      return update({ ackRouteRevision: trip.routeRevision }, checks);
    case "receive":
    case "confirm-return": {
      const returning = op === "confirm-return";
      conflict(trip.state === (returning ? "RETURNING" : "IN_TRANSIT"));
      if (returning) {
        conflict(trip.issue === undefined, "WRONG_STATE", "An open return discrepancy requires reconciliation.");
      } else {
        open(cutoff, now);
        conflict(trip.ackRouteRevision === trip.routeRevision, "ACK_REQUIRED", "The driver must acknowledge the current route.");
      }
      field(body.label === trip.id, "LABEL_MISMATCH", "Match the physical label to the trip.");
      field(quantity(body.countedQuantity));
      conflict(body.countedQuantity === trip.quantity, "COUNT_MISMATCH", "The counted quantity does not match the trip.");
      const balanceChange = returning ? { onHand: wh.onHand + trip.quantity } : { delivered: wh.delivered + trip.quantity };
      return update({ state: returning ? "RETURNED" : "DELIVERED" }, [
        replace("WH", wh, { ...balanceChange, out: wh.out - trip.quantity }),
        slotGuard(state, trip, "delete"),
        ...(returning ? [orderCheck] : [
          replace("ORDER#" + order.id, order, { status: "DELIVERED" }), activeGuard(state, order, "delete"),
        ]),
      ]);
    }
    case "start-return":
      conflict(trip.state === "REVIEW");
      field(reason(body.reason), "INVALID_REASON", "Record why the load is returning.");
      return update({ state: "RETURNING", routeRevision: increment(trip.routeRevision), issue: undefined }, [
        replace("ORDER#" + order.id, order, { status: "CANCELED" }), activeGuard(state, order, "delete"), slot,
      ]);
    default:
      throw new RuleFailure(400, "INVALID_OPERATION", "Unknown domain operation.");
  }
}

function decide(input: Input, now: Instant): Decision {
  switch (input.command.op) {
    case "stock":
    case "pause": return stockOrPause(input);
    case "allocate": return allocate(input, now);
    case "createOrder":
    case "editOrder": return queueOrder(input, now);
    case "cancelOrder":
    case "expireOrder": return closeBeforePickup(input, now);
    case "release":
    case "claim":
    case "unclaim":
    case "expireClaim":
    case "pickup":
    case "report":
    case "overdue":
    case "resume":
    case "reroute":
    case "acknowledge":
    case "receive":
    case "start-return":
    case "confirm-return": return tripCommand(input, now);
    default: throw new RuleFailure(400, "INVALID_OPERATION", "Unknown domain operation.");
  }
}

export const plan: Domain["plan"] = (input): Plan => {
  try {
    const { actor, state, ids, command } = input;
    requireRule(actor.enabled === true && keyPart(actor.sub), 403, "FORBIDDEN", "An enabled membership is required.");
    warehouse(state.wh);
    consistent(keyPart(ids.eventId));
    const { changes, result, event, status } = decide(input, storedTime(input.now));
    const wh = changes.find((change) => change.sk === "WH");
    const current = wh?.kind === "replace" ? wh.item as Warehouse : state.wh;
    consistent(balanced(current) && new Set(changes.map((change) => change.sk)).size === changes.length);
    if (!wh) changes.push(guard("check", "WH", state.wh));
    const before = balances(state.wh);
    const after = balances(current);
    const deltas = Object.fromEntries((Object.keys(before) as (keyof typeof before)[])
      .map((key) => [key, after[key] - before[key]]));
    const records = changes.filter(({ sk }) => !sk.startsWith("SLOT#"));
    const affectedIds = (prefix: string) => records.filter(({ sk }) => sk.startsWith(prefix))
      .map(({ sk }) => sk.slice(prefix.length));
    const changedTrips = changes.flatMap((change) => change.kind === "replace" && change.sk.startsWith("TRIP#")
      ? [change.item as Trip] : []);
    const route = changedTrips[0];
    return {
      ok: true, status: status ?? 200, changes,
      result: { ...result, eventId: ids.eventId, op: command.op, serverTime: input.now },
      event: {
        op: command.op, eventId: ids.eventId, at: input.now, resourceId: result.resourceId,
        orderIds: affectedIds("ORDER#"), tripIds: affectedIds("TRIP#"),
        versions: Object.fromEntries(records.map((change) => [
          change.sk, change.kind === "create" || change.kind === "replace" ? change.item.version : change.expectedVersion,
        ])),
        ...(route && { routeRevision: route.routeRevision, quantity: route.quantity, destinationId: route.destinationId }),
        ...(reason(command.body.reason) && { reason: command.body.reason }),
        deltas, balances: after, ...event,
      },
    };
  } catch (error) {
    if (!(error instanceof RuleFailure)) throw error;
    return { ok: false, status: error.status, error: {
      code: error.code, message: error.message, retryable: error.status >= 500,
    } };
  }
};
