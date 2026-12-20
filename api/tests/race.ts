// Opt-in T06. Consumes a fresh isolated fixture. Never called by npm test.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { Dynamo, env } from "../src/store";
import { check } from "../src/core";
async function main() {
  check(env("CONFIRM_DEMO_RUN") === env("RUN_ID"));
  const db = new Dynamo(),
    base = new URL(env("DEMO_API"));
  check(
    base.protocol === "https:" &&
      !base.username &&
      !base.password &&
      !base.search &&
      !base.hash,
  );
  const id = env("DEMO_TRIP");
  check(/^[a-zA-Z0-9_-]{1,64}$/.test(id));
  const tokens: string[] = JSON.parse(env("DEMO_TOKENS"));
  check(
    Array.isArray(tokens) &&
      tokens.length === 20 &&
      new Set(tokens).size === 20,
  );
  const before = await db.read(["WH", "TRIP#" + id]),
    trip = before["TRIP#" + id];
  check(trip.state === "RESERVED" && !before.WH.paused);
  check(!Object.keys(await db.list("SLOT#")).length);
  const request = async (token: string, path: string, body?: object) => {
    const r = await fetch(
      base.origin + base.pathname.replace(/\/$/, "") + path,
      {
        redirect: "error",
        signal: AbortSignal.timeout(20000),
        method: body ? "POST" : "GET",
        headers: {
          Authorization: "Bearer " + token,
          "Content-Type": "application/json",
          "Idempotency-Key": randomUUID(),
        },
        body: JSON.stringify(body),
      },
    );
    return {
      status: r.status,
      data: (await r.json()) as Record<string, unknown>,
      trace:
        r.headers.get("x-request-id") ??
        r.headers.get("apigw-requestid") ??
        r.headers.get("x-amzn-requestid"),
    };
  };
  const actors = await Promise.all(tokens.map((t) => request(t, "/me")));
  check(
    actors.every(
      (r) => r.status === 200 && r.data.role === "VOLUNTEER" && r.data.actorRef,
    ) && new Set(actors.map((r) => r.data.actorRef)).size === 20,
  );
  const outcomes = await Promise.allSettled(
    tokens.map((t) =>
      request(t, "/trips/" + id + "/claim", { expectedVersion: trip.version }),
    ),
  );
  const results = outcomes.flatMap((x) =>
    x.status === "fulfilled" ? [x.value] : [],
  );
  const wins = results.filter((x) => x.status === 200),
    losses = results.filter((x) => x.status === 409 && x.data.code === "TAKEN");
  const after = await db.read(["WH", "TRIP#" + id]),
    t = after["TRIP#" + id],
    slots = await db.list("SLOT#");
  const events = Object.values(await db.list("EVT#")).filter(
    (e) => e.op === "claim" && e.timeline?.[id],
  );
  const unchanged =
    JSON.stringify(Object.entries(before.WH).sort()) ===
    JSON.stringify(Object.entries(after.WH).sort());
  const evidence = {
    tripId: id,
    requests: results.map((x) => ({ status: x.status, requestId: x.trace })),
    wins: wins.length,
    conflicts: losses.length,
    unresolved: 20 - wins.length - losses.length,
    slots: Object.keys(slots).length,
    claims: events.length,
    unchanged,
    version: t.version,
  };
  console.log(JSON.stringify(evidence));
  assert.ok(
    evidence.wins === 1 &&
      evidence.conflicts === 19 &&
      evidence.slots === 1 &&
      evidence.claims === 1 &&
      unchanged &&
      t.state === "CLAIMED" &&
      t.version === trip.version + 1 &&
      slots["SLOT#" + t.driver]?.tripId === id &&
      events[0].eventId === wins[0].data.eventId,
  );
}
main().catch(() => {
  console.error(
    "T06 failed or unresolved. Inspect the isolated demo run before retrying.",
  );
  process.exitCode = 1;
});
