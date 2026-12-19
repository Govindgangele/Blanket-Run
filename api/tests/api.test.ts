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
function setup() {
  const db = new Memory(),
    api = createApi(db, fake, "client", "https://app");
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
  assert.match((await call("v", "/board")).body, /Private/);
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
