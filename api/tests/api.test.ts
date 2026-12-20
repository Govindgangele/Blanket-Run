import * as real from "../../domain/index";
import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createApi } from "../src/http";
import { sweep } from "../src/sweep";
import { Dynamo, type Action, type Rows, type Store } from "../src/store";
import type { Domain } from "../../shared/contract";
import spec from "../../shared/openapi.json";
class Memory implements Store {
  rows: Rows = {};
  lost = false;
  constructor() {
    this.rows = {
      WH: {
        version: 1,
        paused: false,
        onHand: 20,
        reserved: 20,
        out: 0,
        net: 20,
        delivered: 0,
        waitingIds: [],
      },
      "ORDER#N": {
        id: "N",
        version: 1,
        siteId: "NORTH",
        quantity: 20,
        tripId: "BR",
        status: "ASSIGNED",
        receiveBy: new Date(Date.now() + 3600000).toISOString(),
      },
      "ACTIVE#NORTH": { orderId: "N", version: 1 },
      "SITE#NORTH": { name: "North", area: "N", address: "Private" },
      "SITE#RIVER": { name: "River", area: "R", address: "River gate" },
      "SITE#MAIN": {
        name: "Warehouse",
        area: "M",
        address: "Pickup",
        contact: "Phone",
      },
      "TRIP#BR": {
        id: "BR",
        version: 1,
        orderId: "N",
        destinationId: "NORTH",
        routeRevision: 1,
        ackRouteRevision: 0,
        state: "RESERVED",
        quantity: 20,
      },
    };
    for (const [sub, role, siteId] of [
      ["w", "WAREHOUSE", "MAIN"],
      ["v", "VOLUNTEER"],
      ["v2", "VOLUNTEER"],
      ["n", "SHELTER", "NORTH"],
      ["r", "SHELTER", "RIVER"],
    ])
      this.rows["USER#" + sub] = {
        role,
        siteId,
        enabled: true,
        version: 1,
        actorRef: "alias_" + sub,
      };
  }
  async read(keys: string[]) {
    return structuredClone(
      Object.fromEntries(
        keys.filter((k) => this.rows[k]).map((k) => [k, this.rows[k]]),
      ),
    );
  }
  async list(prefix: string) {
    return this.read(
      Object.keys(this.rows).filter((k) => k.startsWith(prefix)),
    );
  }
  async commit(actions: Action[]) {
    assert.equal(new Set(actions.map((a) => a.sk)).size, actions.length);
    for (const a of actions) {
      const r = this.rows[a.sk];
      if (
        a.absent
          ? r
          : !r || Object.entries(a.guard!).some(([k, v]) => r[k] !== v)
      )
        throw Object.assign(Error(), {
          CancellationReasons: [{ Code: "ConditionalCheckFailed" }],
        });
    }
    for (const a of actions) {
      if (a.put) this.rows[a.sk] = a.put;
      if (a.remove) delete this.rows[a.sk];
    }
    if (this.lost) {
      this.lost = false;
      throw Error("Timeout");
    }
  }
}
const fake: Domain = {
  preview: () => ({
    expectedVersion: 1,
    validUntil: new Date(Date.now() + 30000).toISOString(),
    winners: [],
    skipped: [],
    remainingAvailable: 0,
  }),
  candidates: () => [],
  plan: ({ actor, command, state, ids, now }) => {
    if (command.op !== "claim" && command.op !== "expireClaim")
      throw Error("Unexpected fake call");
    const t = state.trips.BR,
      expire = command.op === "expireClaim",
      version = t.version + 1;
    return {
      ok: true,
      status: 200,
      event: {},
      result: {
        op: command.op,
        eventId: ids.eventId,
        resourceId: t.id,
        version,
        serverTime: now,
      },
      changes: [
        {
          kind: "replace",
          sk: "TRIP#BR",
          expectedVersion: t.version,
          item: {
            ...t,
            version,
            state: expire ? "RESERVED" : "CLAIMED",
            driver: expire ? undefined : actor.sub,
            expiresAt: expire
              ? undefined
              : new Date(Date.now() + 60000).toISOString(),
          },
        },
        expire
          ? {
              kind: "delete",
              sk: "SLOT#" + t.driver,
              expectedVersion: 1,
              match: { tripId: "BR" },
            }
          : {
              kind: "create",
              sk: "SLOT#" + actor.sub,
              item: { tripId: "BR", version: 1 },
            },
      ],
    };
  },
};
function setup(domain: Domain = fake) {
  const db = new Memory(),
    api = createApi(db, domain, "client", "https://app");
  const call = (
    sub: string,
    path: string,
    body?: object,
    key: string = randomUUID(),
    method = body ? "POST" : "GET",
  ) =>
    api({
      requestContext: {
        http: { method },
        authorizer: {
          jwt: {
            claims: {
              sub,
              client_id: "client",
              token_use: "access",
              exp: Date.now() / 1000 + 90,
            },
          },
        },
      },
      headers: { "idempotency-key": key },
      rawPath: "/api" + path,
      body: JSON.stringify(body),
    });
  return { db, call, api };
}
const claim = "/trips/BR/claim",
  v = { expectedVersion: 1 };
test("all contract routes registered, no public sweep", async () => {
  const { call } = setup();
  let n = 0;
  for (const [path, methods] of Object.entries(spec.paths))
    for (const method of Object.keys(methods)) {
      const r = await call(
        "w",
        path.replace("{tripId}", "BR").replace("{orderId}", "N"),
        undefined,
        "bad",
        method.toUpperCase(),
      );
      assert.notEqual(JSON.parse(r.body).code, "NOT_FOUND");
      n++;
    }
  assert.equal(n, 24);
  assert.equal((await call("w", "/sweep")).statusCode, 404);
});
test("membership and request validation", async () => {
  const { api, db, call } = setup();
  assert.equal((await api({})).statusCode, 401);
  assert.equal((await call("r", "/orders/N")).statusCode, 404);
  assert.equal((await call("n", claim, v)).statusCode, 403);
  assert.equal(
    (await call("v", claim, { ...v, role: "WAREHOUSE" })).statusCode,
    400,
  );
  assert.equal((await call("v", claim, v, "bad")).statusCode, 400);
  db.rows["USER#v"].enabled = false;
  assert.equal((await call("v", "/board")).statusCode, 403);
});
test("local claim race leaves one slot, event and receipt", async () => {
  const { db, call } = setup();
  const results = await Promise.all(
    ["v", "v2"].map((id) => call(id, claim, v)),
  );
  assert.deepEqual(results.map((x) => x.statusCode).sort(), [200, 409]);
  for (const prefix of ["SLOT#", "EVT#", "CMD#"])
    assert.equal(Object.keys(await db.list(prefix)).length, 1);
  assert.equal(db.rows.WH.reserved, 20);
  assert.equal(
    JSON.parse((await call("w", "/trips/BR/events")).body).items.length,
    1,
  );
});
test("response loss, replay, changed payload and revoked member", async () => {
  const { db, call } = setup();
  db.lost = true;
  const key = randomUUID();
  const first = await call("v", claim, v, key);
  assert.equal(first.statusCode, 200);
  assert.equal((await call("v", claim, v, key)).body, first.body);
  assert.equal(
    JSON.parse((await call("v", claim, { expectedVersion: 2 }, key)).body).code,
    "KEY_REUSED",
  );
  db.rows["USER#v"].enabled = false;
  assert.equal((await call("v", claim, v, key)).statusCode, 403);
});
test("directions visible only during active hold, worker is repeatable", async () => {
  const { db, call } = setup();
  assert.doesNotMatch((await call("v", "/board")).body, /Private|onHand/);
  await call("v", claim, v);
  assert.match((await call("v", "/board")).body, /Pickup/);
  assert.doesNotMatch((await call("v2", "/board")).body, /Private/);
  db.rows["TRIP#BR"].expiresAt = new Date(0).toISOString();
  assert.doesNotMatch((await call("v", "/board")).body, /Private/);
  await sweep(db, fake);
  await sweep(db, fake);
  assert.equal(db.rows["TRIP#BR"].state, "RESERVED");
  assert.equal(db.rows["SLOT#v"], undefined);
});
test("Dynamo request uses separate conditional actions without AWS calls", async () => {
  process.env.TABLE_NAME = "local";
  process.env.RUN_ID = "sample";
  const db = new Dynamo();
  let items: any;
  db.db.send = async (cmd: any) => {
    items = cmd.input.TransactItems;
  };
  await db.commit([
    { sk: "WH", guard: { version: 2, paused: false } },
    { sk: "EVT#x", put: { x: 1 }, absent: true },
  ]);
  assert.equal(items[0].ConditionCheck.Key.PK, "NET#sample");
  assert.match(items[1].Put.ConditionExpression, /attribute_not_exists/);
});

test("real domain: allocate, reroute, require driver acknowledgment and receive once", async () => {
  const { db, call } = setup(real);
  const wh = db.rows.WH;
  wh.reserved = 0;
  delete db.rows["TRIP#BR"];
  delete db.rows["ACTIVE#NORTH"];
  delete db.rows["ORDER#N"];
  const send = async (user: string, path: string, body?: object) => {
    const r = await call(user, path, body);
    assert.ok(r.statusCode < 300, path + " " + r.body);
    return JSON.parse(r.body);
  };
  for (const sub of ["n", "r"])
    await send(sub, "/orders", {
      quantity: 20,
      urgency: sub === "n" ? "URGENT" : "STANDARD",
      reason: "cold",
      receiveBy: new Date(Date.now() + 3600000).toISOString(),
    });
  const { expectedVersion, winners, validUntil } = await send(
    "w",
    "/allocation-preview",
  );
  const res = await send("w", "/allocate", {
    expectedVersion,
    winners,
    validUntil,
  });
  const id = res.tripIds[winners[0]],
    p = "/trips/" + id + "/";
  const trip = () => db.rows["TRIP#" + id];
  const act = (sub: string, op: string, b = {}, route = true) =>
    send(sub, p + op, {
      expectedVersion: trip().version,
      ...(route ? { expectedRouteRevision: trip().routeRevision } : {}),
      ...b,
    });
  await act("v", "claim", {}, false);
  await act("w", "pickup", { label: id, driverRef: "alias_v" }, false);
  await act("n", "report", { reason: "closed" });
  const { queueVersion, orderIds } = await send("w", p + "candidates");
  await act("w", "reroute", {
    queueVersion,
    orderId: orderIds[0],
    reason: "confirmed",
  });
  assert.equal((await call("n", "/trips/" + id)).statusCode, 404);
  assert.deepEqual(JSON.parse((await call("n", "/board")).body).trips, []);
  await directions(call, id);
  const early = await call("r", p + "receive", {
    expectedVersion: trip().version,
    expectedRouteRevision: trip().routeRevision,
    label: id,
    countedQuantity: 20,
  });
  assert.equal(early.statusCode, 409);
  assert.equal(JSON.parse(early.body).code, "ACK_REQUIRED");
  assert.equal(db.rows.WH.out, 20);
  await act("v", "acknowledge");
  await directions(call, id, "River gate");
  await act("r", "receive", { label: id, countedQuantity: 20 });
  assert.equal(db.rows.WH.delivered, 20);
  assert.equal(db.rows.WH.out, 0);
  assert.equal(db.rows.WH.onHand, 0);
  assert.equal(db.rows["SLOT#v"], undefined);
  const duplicate = await call("r", p + "receive", {
    expectedVersion: trip().version,
    expectedRouteRevision: trip().routeRevision,
    label: id,
    countedQuantity: 20,
  });
  assert.equal(duplicate.statusCode, 409);
  assert.equal(db.rows.WH.delivered, 20);
});

type Call = ReturnType<typeof setup>["call"];
async function directions(
  call: Call,
  id: string,
  address?: string,
  pickup?: string,
) {
  const board = JSON.parse((await call("v", "/board")).body);
  assert.equal(board.slotTripId, id);
  const direct = await call("v", "/trips/" + id);
  assert.equal(direct.statusCode, 200);
  for (const card of [
    board.trips.find((t: { id: string }) => t.id === id),
    JSON.parse(direct.body),
  ]) {
    assert.equal(card.contact, "Phone");
    assert.equal(card.address, address);
    assert.equal(card.pickupAddress, pickup);
  }
}
async function hidden(call: Call, sub = "v") {
  assert.equal((await call(sub, "/trips/BR")).statusCode, 404);
  const b = JSON.parse((await call(sub, "/board")).body);
  assert.deepEqual(b.trips, []);
  assert.equal(b.slotTripId, undefined);
}
const now = "2026-12-20T12:00:00.123Z",
  later = now.replace("123Z", "1235Z");
test("custody survives pause, cutoff, review and return without disclosing directions", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.parse(now) });
  const { db, call } = setup(real);
  const offer = JSON.parse((await call("v", "/board")).body).trips[0];
  for (const k of ["driverRef", "contact", "address", "pickupAddress"])
    assert.equal(offer[k], undefined);
  assert.equal((await call("v", claim, v)).statusCode, 200);
  await hidden(call, "v2");
  await directions(call, "BR", undefined, "Pickup");
  db.rows.WH.paused = true;
  await directions(call, "BR");
  db.rows.WH.paused = false;
  db.rows["TRIP#BR"].expiresAt = later;
  db.rows["ORDER#N"].receiveBy = later;
  await sweep(db, real);
  await directions(call, "BR", undefined, "Pickup");
  assert.equal(
    (
      await call("w", "/trips/BR/pickup", {
        expectedVersion: 2,
        label: "BR",
        driverRef: "alias_v",
      })
    ).statusCode,
    200,
  );
  await directions(call, "BR", "Private");
  await sweep(db, real);
  assert.equal(db.rows["TRIP#BR"].state, "IN_TRANSIT");
  t.mock.timers.tick(1);
  await directions(call, "BR");
  await sweep(db, real);
  assert.equal(db.rows["TRIP#BR"].state, "REVIEW");
  await directions(call, "BR");
  assert.equal(
    (
      await call("w", "/trips/BR/start-return", {
        expectedVersion: 4,
        expectedRouteRevision: 1,
        reason: "closed",
      })
    ).statusCode,
    200,
  );
  await directions(call, "BR", undefined, "Pickup");
  assert.equal(
    (
      await call("w", "/trips/BR/confirm-return", {
        expectedVersion: 5,
        expectedRouteRevision: 2,
        label: "BR",
        countedQuantity: 20,
      })
    ).statusCode,
    200,
  );
  await hidden(call);
});
test("fractional eligibility across read, claim and worker", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.parse(now) });
  for (const [digits, open] of [
    ["124", true],
    ["1235", true],
    ["12300001", true],
    ["1230", false],
    ["123", false],
    ["122", false],
  ] as const) {
    const { db, call } = setup(real);
    db.rows["ORDER#N"].receiveBy = now.replace("123Z", digits + "Z");
    assert.equal(
      JSON.parse((await call("v", "/board")).body).trips.length,
      Number(open),
    );
    assert.equal((await call("v", claim, v)).statusCode, open ? 200 : 409);
    if (open) await directions(call, "BR", undefined, "Pickup");
    await sweep(db, real);
    assert.equal(db.rows["TRIP#BR"].state, open ? "CLAIMED" : "VOID");
    if (!open) await hidden(call);
  }
});
test("fractional order and exact preview approval", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.parse(now) });
  const { db, call } = setup(real);
  db.rows.WH.onHand = db.rows.WH.net = 40;
  const order = { quantity: 20, urgency: "STANDARD", receiveBy: later };
  assert.equal(
    (await call("r", "/orders", { ...order, receiveBy: "bad" })).statusCode,
    400,
  );
  assert.equal((await call("r", "/orders", order)).statusCode, 201);
  const { expectedVersion, winners, validUntil } = JSON.parse(
    (await call("w", "/allocation-preview")).body,
  );
  assert.equal(validUntil, later);
  const allocate = (until: string) =>
    call("w", "/allocate", { expectedVersion, winners, validUntil: until });
  assert.equal((await allocate(later.replace("1235", "1236"))).statusCode, 409);
  assert.equal((await allocate(later)).statusCode, 200);
});
test("timeout and normal failures carry sanitized log references", async (t) => {
  const { db, api, call } = setup(real);
  const logs: string[] = [];
  t.mock.method(console, "log", (line: string) => logs.push(line));
  db.commit = async () => {
    throw Error("private-error");
  };
  const timeout = await call("v", claim, v);
  assert.equal(timeout.statusCode, 503);
  const json = JSON.parse(timeout.body);
  assert.equal(json.retryable, true);
  assert.deepEqual(Object.keys(json).sort(), ["code", "message", "retryable"]);
  assert.doesNotMatch(logs.join(" "), /private-error|unsafe/);
  for (const [r, id] of [
    [timeout, undefined],
    [await api({}), undefined],
    [
      await api({ requestContext: { requestId: "unsafe\r\nvalue" } }),
      undefined,
    ],
    [await api({ requestContext: { requestId: "trace-123" } }), "trace-123"],
  ] as const) {
    const ref = (r.headers as Record<string, string>)["X-Request-Id"];
    assert.ok(ref);
    assert.equal(ref, JSON.parse(logs.shift()!).requestId);
    if (id) assert.equal(ref, id);
    assert.doesNotMatch(JSON.stringify(r), /private-error|unsafe/);
  }
});
const stock = {
  expectedVersion: 1,
  kind: "INTAKE",
  reference: "stock-1",
  reason: "donation",
  delta: 10,
};
test("intake replay and uniqueness preserve unrelated conflicts", async () => {
  const { db, call } = setup(real),
    key = randomUUID();
  const first = await call("w", "/stock", stock, key);
  assert.equal(first.statusCode, 200);
  assert.equal((await call("w", "/stock", stock, key)).body, first.body);
  assert.equal(
    JSON.parse((await call("w", "/stock", { ...stock, delta: 11 }, key)).body)
      .code,
    "KEY_REUSED",
  );
  const duplicate = await call("w", "/stock", { ...stock, expectedVersion: 2 });
  assert.equal(duplicate.statusCode, 409);
  assert.deepEqual(JSON.parse(duplicate.body), {
    code: "DUPLICATE_REFERENCE",
    message: "This stock reference has already been used.",
    retryable: false,
  });
  const next = { ...stock, reference: "stock-2" };
  assert.equal(
    JSON.parse((await call("w", "/stock", next)).body).code,
    "WRONG_STATE",
  );
  assert.equal(
    (await call("w", "/stock", { ...next, expectedVersion: 2 })).statusCode,
    200,
  );
  assert.equal(db.rows.WH.net, 40);
  assert.equal(Object.keys(await db.list("EVT#")).length, 2);
});
test("concurrent duplicate intake credits once", async () => {
  const { db, call } = setup(real);
  const responses = await Promise.all([
    call("w", "/stock", stock),
    call("w", "/stock", stock),
  ]);
  assert.deepEqual(responses.map((r) => r.statusCode).sort(), [200, 409]);
  assert.equal(
    JSON.parse(responses.find((r) => r.statusCode === 409)!.body).code,
    "DUPLICATE_REFERENCE",
  );
  assert.equal(db.rows.WH.onHand, 30);
  assert.equal(db.rows.WH.net, 30);
  for (const prefix of ["EVT#", "CMD#", "INTAKE#"])
    assert.equal(Object.keys(await db.list(prefix)).length, 1);
});

test("exact hold expiry hides both reads before cleanup and forbids pickup", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.parse(now) });
  const { db, call } = setup(real);
  assert.equal((await call("v", claim, v)).statusCode, 200);
  db.rows["TRIP#BR"].expiresAt = now.replace("123Z", "1230Z");
  await hidden(call);
  const denied = await call("w", "/trips/BR/pickup", {
    expectedVersion: 2,
    label: "BR",
    driverRef: "alias_v",
  });
  assert.equal(denied.statusCode, 409);
  assert.equal(JSON.parse(denied.body).code, "EXPIRED");
  await sweep(db, real);
  assert.equal(db.rows["TRIP#BR"].state, "RESERVED");
  assert.equal(db.rows.WH.reserved, 20);
  assert.equal(db.rows["SLOT#v"], undefined);
});

test("stale pickup conflicts after the first pickup clears the timer", async () => {
  const { db, call } = setup(real);
  await call("v", claim, v);
  const body = { expectedVersion: 2, label: "BR", driverRef: "alias_v" };
  const key = randomUUID(),
    path = "/trips/BR/pickup";
  const first = await call("w", path, body, key);
  assert.equal(first.statusCode, 200);
  assert.equal(db.rows["TRIP#BR"].expiresAt, undefined);
  assert.equal((await call("w", path, body, key)).body, first.body);
  for (const expectedVersion of [2, 3]) {
    const stale = await call("w", path, { ...body, expectedVersion });
    assert.equal(stale.statusCode, 409);
    assert.equal(JSON.parse(stale.body).code, "WRONG_STATE");
  }
  assert.equal(db.rows.WH.out, 20);
  assert.equal(Object.keys(await db.list("EVT#")).length, 2);
});
test("sweep records malformed deadlines and still expires a later reservation", async () => {
  const { db } = setup(real);
  db.rows = {
    "ORDER#bad": { id: "bad", status: "WAITING", receiveBy: "bad" },
    "ORDER#hold": {
      id: "hold",
      tripId: "hold",
      status: "ASSIGNED",
      receiveBy: new Date(Date.now() + 60000).toISOString(),
    },
    "TRIP#hold": { state: "CLAIMED", expiresAt: "broken" },
    ...db.rows,
  };
  db.rows["ORDER#N"].receiveBy = new Date(0).toISOString();
  await assert.rejects(sweep(db, real), /Sweep failed/);
  assert.equal(db.rows["ORDER#N"].status, "EXPIRED");
  assert.equal(db.rows["TRIP#BR"].state, "VOID");
  assert.equal(db.rows.WH.reserved, 0);
  assert.equal(db.rows["ORDER#bad"].status, "WAITING");
});
for (const failures of [1, 3])
  test(
    "lost commit response with " + failures + " failed recovery reads",
    async () => {
      const { db, call } = setup(real);
      const key = randomUUID(),
        read = db.read.bind(db);
      let attempts = 0,
        commits = 0;
      const commit = db.commit.bind(db);
      db.commit = async (actions) => {
        commits++;
        await commit(actions);
      };
      db.lost = true;
      db.read = async (keys) => {
        if (
          keys[0].startsWith("CMD#") &&
          db.rows[keys[0]] &&
          ++attempts <= failures
        )
          throw Object.assign(Error("temporary"), { name: "TimeoutError" });
        return read(keys);
      };
      const r = await call("w", "/stock", stock, key);
      assert.equal(r.statusCode, failures === 1 ? 200 : 503);
      assert.equal(attempts, failures === 1 ? 2 : 3);
      if (failures === 3) assert.equal(JSON.parse(r.body).retryable, true);
      const retry = await call("w", "/stock", stock, key);
      assert.equal(retry.statusCode, 200);
      if (failures === 1) assert.equal(retry.body, r.body);
      assert.equal(commits, 1);
      assert.equal(db.rows.WH.onHand, 30);
      assert.equal(Object.keys(await db.list("EVT#")).length, 1);
    },
  );

test("reroute outside review rejects stale and current requests without writing", async () => {
  const { db, call } = setup(real);
  const before = structuredClone(db.rows);
  for (const queueVersion of [1, 0]) {
    const r = await call("w", "/trips/BR/reroute", {
      expectedVersion: 1,
      expectedRouteRevision: 1,
      queueVersion,
      orderId: "R",
      reason: "test",
    });
    assert.equal(r.statusCode, 409);
    assert.equal(JSON.parse(r.body).code, "WRONG_STATE");
  }
  assert.deepEqual(db.rows, before);
});
for (const mode of ["recover", "revoked", "exhausted"]) {
  test("membership retry after lost commit: " + mode, async () => {
    const { db, call } = setup(real);
    const key = randomUUID(),
      receipt = "CMD#w#" + key;
    const read = db.read.bind(db),
      commit = db.commit.bind(db);
    let checks = 0,
      receipts = 0,
      commits = 0;
    db.lost = true;
    db.commit = async (actions) => {
      commits++;
      await commit(actions);
    };
    db.read = async (keys) => {
      if (db.rows[receipt]) {
        if (keys.includes("USER#w")) {
          checks++;
          if (checks === 1 || mode === "exhausted")
            throw Object.assign(Error("temporary"), { name: "TimeoutError" });
          if (mode === "revoked") db.rows["USER#w"].enabled = false;
        }
        if (keys.includes(receipt)) receipts++;
      }
      return read(keys);
    };
    const r = await call("w", "/stock", stock, key);
    assert.equal(
      r.statusCode,
      mode === "recover" ? 200 : mode === "revoked" ? 403 : 503,
    );
    assert.equal(checks, mode === "exhausted" ? 3 : 2);
    assert.equal(receipts, mode === "recover" ? 1 : 0);
    if (mode === "recover")
      assert.deepEqual(JSON.parse(r.body), db.rows[receipt].result);
    else assert.equal(JSON.parse(r.body).retryable, mode === "exhausted");
    assert.equal(commits, 1);
    assert.equal(db.rows.WH.onHand, 30);
    assert.equal(Object.keys(await db.list("EVT#")).length, 1);
  });
}
