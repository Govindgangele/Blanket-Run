import { createHash, randomUUID } from "node:crypto";
import type {
  Actor,
  Command,
  Domain,
  Input,
  Change,
} from "../../shared/contract";
import type { Action, Row, Rows, Store } from "./store";
import {
  check,
  compareUtc,
  Failure,
  graph,
  member,
  snapshot,
  utc,
} from "./core";

function guardFor(row: Row) {
  return Object.fromEntries(
    [
      "version",
      "state",
      "status",
      "orderId",
      "tripId",
      "driver",
      "expiresAt",
      "paused",
      "enabled",
      "role",
      "siteId",
      "destinationId",
      "routeRevision",
      "receiveBy",
    ]
      .filter((k) => row[k] !== undefined)
      .map((k) => [k, row[k]]),
  );
}
function actionsFor(rows: Rows, changes: Change[], actor: Actor, c: Command) {
  const actions = new Map<string, Action>();
  for (const change of changes) {
    const sk = change.sk;
    check(
      /^(WH|(TRIP|ORDER|SLOT|ACTIVE)#[^#]+)$/.test(sk) && !actions.has(sk),
      503,
      "BAD_PLAN",
    );
    if (change.kind === "create")
      actions.set(sk, { sk, absent: true, put: change.item });
    else {
      check(rows[sk]?.version === change.expectedVersion);
      const guard = guardFor(rows[sk]);
      if ("match" in change)
        for (const [k, v] of Object.entries(change.match ?? {})) {
          check(rows[sk][k] === v);
          guard[k] = v;
        }
      actions.set(sk, {
        sk,
        guard,
        remove: change.kind === "delete",
        put: change.kind === "replace" ? change.item : undefined,
      });
    }
  }
  for (const [sk, row] of Object.entries(rows)) {
    if (actions.has(sk)) continue;
    if (
      ["allocate", "reroute"].includes(c.op) &&
      sk.startsWith("ACTIVE#") &&
      rows["ORDER#" + row.orderId]?.status === "WAITING"
    )
      continue;
    if (c.op === "allocate" && sk.startsWith("ORDER#")) continue;
    if (c.op === "claim" && sk.startsWith("ACTIVE#")) continue;
    actions.set(sk, { sk, guard: guardFor(row) });
  }
  if (actor.role !== "SYSTEM")
    actions.set("USER#" + actor.sub, {
      sk: "USER#" + actor.sub,
      guard: guardFor(actor),
    });
  return [...actions.values()];
}
function validate(
  a: Actor,
  c: Command,
  rows: Rows,
  domain: Domain,
  now: string,
) {
  const s = snapshot(rows),
    { op, body: b } = c;
  const t = c.tripId ? s.trips[c.tripId] : undefined,
    o = s.orders[c.orderId ?? t?.orderId ?? ""];
  if (a.role === "SHELTER" && o) check(o.siteId === a.siteId, 404, "NOT_FOUND");
  if (a.role === "VOLUNTEER" && op !== "claim")
    check(t?.driver === a.sub, 404, "NOT_FOUND");
  if (op === "reroute") check(t?.state === "REVIEW", 409, "WRONG_STATE");
  if (op === "stock" && b.kind === "INTAKE")
    check(Number(b.delta) > 0, 400, "INVALID_INTAKE");
  if (["createOrder", "editOrder"].includes(op))
    check(compareUtc(b.receiveBy, now, true) > 0, 400, "INVALID_DEADLINE");
  if (op === "pickup")
    check(t?.state === "CLAIMED" && t.version === b.expectedVersion);
  if (op === "claim")
    check(t?.state === "RESERVED" && !s.slots[a.sub], 409, "TAKEN");
  if (["claim", "pickup", "allocate"].includes(op))
    check(!s.wh.paused, 409, "PAUSED");
  if (t) {
    check(o?.siteId === t.destinationId && o.quantity === t.quantity);
    if (!["RETURNING", "RETURNED", "VOID"].includes(t.state))
      check(o.tripId === t.id);
    if (
      t.driver &&
      ["CLAIMED", "IN_TRANSIT", "RETURNING", "REVIEW"].includes(t.state)
    )
      check(s.slots[t.driver]?.tripId === t.id);
    if (b.expectedRouteRevision !== undefined)
      check(b.expectedRouteRevision === t.routeRevision, 409, "ROUTE_CHANGED");
    if (b.label !== undefined) check(b.label === t.id, 400, "LABEL_MISMATCH");
    if (b.countedQuantity !== undefined)
      check(t.quantity === b.countedQuantity, 409, "COUNT_MISMATCH");
    if (op === "pickup") {
      const driver = rows["USER#" + t.driver];
      check(
        t.driver &&
          driver?.enabled &&
          driver.role === "VOLUNTEER" &&
          driver.actorRef === b.driverRef,
      );
      check(compareUtc(t.expiresAt!, now) > 0, 409, "EXPIRED");
    }
    if (["claim", "pickup", "receive", "resume", "acknowledge"].includes(op))
      check(compareUtc(o.receiveBy, now) > 0, 409, "EXPIRED");
    if (op === "receive")
      check(t.ackRouteRevision === t.routeRevision, 409, "ACK_REQUIRED");
    if (op === "reroute")
      check(
        b.queueVersion === s.wh.version &&
          domain.candidates(s, t.id, now)[0] === b.orderId,
        409,
        "QUEUE_CHANGED",
      );
  }
  if (b.expectedVersion !== undefined)
    check(
      b.expectedVersion === (t ?? o ?? s.wh).version,
      409,
      op === "allocate" ? "QUEUE_CHANGED" : "WRONG_STATE",
    );
  if (op === "expireOrder")
    check(
      compareUtc(o.receiveBy, now) <= 0 &&
        (!o.tripId ||
          o.status === "WAITING" ||
          s.trips[o.tripId]?.version === b.expectedTripVersion),
    );
  if (op === "expireClaim")
    check(
      t?.state === "CLAIMED" &&
        compareUtc(t.expiresAt!, now) <= 0 &&
        compareUtc(o.receiveBy, now) > 0,
    );
  if (op === "overdue")
    check(t?.state === "IN_TRANSIT" && compareUtc(o.receiveBy, now) <= 0);
  if (op === "cancelOrder" && o.tripId && o.status === "ASSIGNED")
    check(b.expectedTripVersion === s.trips[o.tripId]?.version);
  if (op === "allocate") {
    const p = domain.preview(s, now),
      until = b.validUntil;
    check(
      compareUtc(until, now, true) > 0 &&
        compareUtc(until, p.validUntil, true) <= 0 &&
        JSON.stringify(p.winners) === JSON.stringify(b.winners),
      409,
      "QUEUE_CHANGED",
    );
  }
  return s;
}
export async function run(
  db: Store,
  d: Domain,
  actor: Actor,
  c: Command,
  key: string,
) {
  const { op, body: b } = c,
    sk = "CMD#" + actor.sub + "#" + key;
  const fingerprint = createHash("sha256")
    .update(
      JSON.stringify([
        op,
        c.orderId,
        c.tripId,
        Object.entries(b).sort(([k], [j]) => k.localeCompare(j)),
      ]),
    )
    .digest("hex");
  const ids: Input["ids"] = {
    orderId: randomUUID(),
    eventId: randomUUID(),
    tripIds: Object.fromEntries(
      ((b.winners ?? []) as string[]).map((id) => [id, randomUUID()]),
    ),
  };
  // A write may already have committed. Retry authorization and receipt reads together, never the write.
  async function readReceipt(recovering: boolean) {
    for (let attempt = 0; ; attempt++) {
      try {
        if (recovering && actor.role !== "SYSTEM") {
          const current = await member(db, actor.sub);
          check(
            current.version === actor.version &&
              current.role === actor.role &&
              current.siteId === actor.siteId,
            403,
            "FORBIDDEN",
          );
        }
        return (await db.read([sk]))[sk];
      } catch (error) {
        if (!recovering || error instanceof Failure) throw error;
        if (attempt >= 2) throw new Failure(503, "UNAVAILABLE");
        await new Promise((resolve) =>
          setTimeout(resolve, Math.random() * 40 * (attempt + 1)),
        );
      }
    }
  }
  async function replay(recovering = false) {
    const cmd = await readReceipt(recovering);
    if (!cmd) return;
    check(cmd.fingerprint === fingerprint, 409, "KEY_REUSED");
    check(
      cmd.role === actor.role && cmd.siteId === actor.siteId,
      403,
      "FORBIDDEN",
    );
    check(
      Date.now() - Date.parse(cmd.at) < 7 * 86400000,
      409,
      "REPLAY_EXPIRED",
    );
    return { status: cmd.status, data: cmd.result, replay: true };
  }
  for (let i = 0; i < 3; i++) {
    try {
      const cached = await replay();
      if (cached) return cached;
      const rows = await graph(db, actor, c),
        now = utc(),
        state = validate(actor, c, rows, d, now);
      const command =
        op === "pickup"
          ? { ...c, body: { ...b, driverRef: state.trips[c.tripId!].driver } }
          : c;
      const p = d.plan({ state, now, actor, command, ids });
      if (!p.ok) throw new Failure(p.status, p.error.code);
      check(
        p.changes.some((x) => x.kind !== "check"),
        503,
        "EMPTY_PLAN",
      );
      const actions = actionsFor(rows, p.changes, actor, c);
      const timeline: Row = {};
      for (const x of actions)
        if (x.sk.startsWith("TRIP#") && x.put) {
          const t = x.put;
          timeline[t.id] = {
            version: t.version,
            eventId: ids.eventId,
            at: now,
            op,
            role: actor.role,
            tripId: t.id,
            routeRevision: t.routeRevision,
            quantity: t.quantity,
            reason: b.reason,
          };
        }
      if (op === "stock")
        actions.push({
          sk: "INTAKE#" + b.reference,
          absent: true,
          put: { delta: b.delta, reason: b.reason, at: now },
        });
      actions.push(
        {
          sk: "EVT#" + ids.eventId,
          absent: true,
          put: {
            ...p.event,
            op,
            at: now,
            eventId: ids.eventId,
            actorRef: actor.actorRef ?? "SYSTEM",
            timeline,
          },
        },
        {
          sk,
          absent: true,
          put: {
            fingerprint,
            status: p.status,
            result: p.result,
            role: actor.role,
            siteId: actor.siteId,
            at: now,
            ttlEpoch: Math.floor(Date.now() / 1000) + 8 * 86400,
          },
        },
      );
      await db.commit(actions);
      return { status: p.status, data: p.result, replay: false };
    } catch (e: any) {
      const cached = await replay(true);
      if (cached) return cached;
      if (e instanceof Failure) throw e;
      const conditional = e.CancellationReasons?.some(
        (r: Row) => r.Code === "ConditionalCheckFailed",
      );
      if (conditional) {
        // Only a confirmed permanent record can distinguish reuse from another conflict.
        if (op === "stock") {
          const intake = "INTAKE#" + b.reference;
          if ((await db.read([intake]))[intake])
            throw new Failure(409, "DUPLICATE_REFERENCE");
        }
        if (op === "claim") {
          const latest = await graph(db, actor, c);
          if (
            latest["TRIP#" + c.tripId].state !== "RESERVED" ||
            latest["SLOT#" + actor.sub]
          )
            throw new Failure(409, "TAKEN");
        }
        throw new Failure(
          409,
          op === "allocate" ? "QUEUE_CHANGED" : "WRONG_STATE",
        );
      }
      if (
        i === 2 ||
        !(
          /Throttl|Throughput|TransactionConflict/.test(e.name) ||
          e.CancellationReasons?.some((r: Row) =>
            /TransactionConflict|Throttl|Throughput/.test(r.Code),
          )
        )
      )
        throw new Failure(503, "UNAVAILABLE");
      await new Promise((r) => setTimeout(r, Math.random() * 40 * (i + 1)));
    }
  }
  throw new Failure(503, "UNAVAILABLE");
}
