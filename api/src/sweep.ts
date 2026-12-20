import * as domain from "../../domain/index";
import type { Actor, Domain, Command } from "../../shared/contract";
import { Dynamo, type Store } from "./store";
import { run } from "./write";
import { Failure, compareUtc, utc } from "./core";
const actor: Actor = {
  role: "SYSTEM",
  enabled: true,
  sub: "SYSTEM",
  version: 1,
};
export async function sweep(db: Store, d: Domain) {
  const orders = await db.list("ORDER#"),
    trips = await db.list("TRIP#");
  let processed = 0,
    errors = 0;
  async function apply(c: Command, deadline: string) {
    const key = [c.op, c.tripId ?? c.orderId, c.body.expectedVersion].join(":");
    await run(db, d, actor, c, key);
    processed++;
    console.log(
      JSON.stringify({
        operation: c.op,
        lagMs: Date.now() - Date.parse(deadline),
      }),
    );
  }
  for (const o of Object.values(orders)) {
    try {
      if (!["WAITING", "ASSIGNED"].includes(o.status)) continue;
      const t = trips["TRIP#" + o.tripId];
      const now = utc();
      if (compareUtc(o.receiveBy, now) <= 0) {
        if (t?.state === "IN_TRANSIT")
          await apply(
            {
              op: "overdue",
              tripId: t.id,
              body: {
                expectedVersion: t.version,
                expectedRouteRevision: t.routeRevision,
              },
            },
            o.receiveBy,
          );
        else if (
          o.status === "WAITING" ||
          ["CLAIMED", "RESERVED"].includes(t?.state)
        )
          await apply(
            {
              op: "expireOrder",
              orderId: o.id,
              body: {
                expectedVersion: o.version,
                expectedTripVersion: t?.version,
              },
            },
            o.receiveBy,
          );
      } else if (t?.state === "CLAIMED" && compareUtc(t.expiresAt, now) <= 0)
        await apply(
          {
            op: "expireClaim",
            tripId: t.id,
            body: { expectedVersion: t.version },
          },
          t.expiresAt,
        );
    } catch (e) {
      // Isolate invalid deadlines as well as failed expiry transactions.
      if (!(e instanceof Failure && [404, 409].includes(e.status))) errors++;
    }
  }
  console.log(JSON.stringify({ processed, errors }));
  if (errors) throw Error("Sweep failed");
  return { processed };
}
export const handler = () => sweep(new Dynamo(), domain);
