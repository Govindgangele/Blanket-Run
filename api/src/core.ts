import type { Actor, Snapshot, Command } from "../../shared/contract";
import type { Rows, Row, Store } from "./store";
export class Failure extends Error {
  constructor(
    public status: number,
    public code: string,
  ) {
    super(code);
  }
}
export function check(
  test: unknown,
  status = 409,
  code = "WRONG_STATE",
): asserts test {
  if (!test) throw new Failure(status, code);
}
export const utc = () => new Date().toISOString();
export function group(rows: Rows, type: string) {
  return Object.fromEntries(
    Object.entries(rows)
      .filter(([k]) => k.startsWith(type + "#"))
      .map(([k, v]) => [k.slice(type.length + 1), v]),
  );
}
export function snapshot(rows: Rows): Snapshot {
  return {
    wh: rows.WH,
    orders: group(rows, "ORDER"),
    trips: group(rows, "TRIP"),
    active: group(rows, "ACTIVE"),
    slots: group(rows, "SLOT"),
  } as Snapshot;
}
export async function member(db: Store, sub: string) {
  const key = "USER#" + sub;
  const u = (await db.read([key]))[key];
  check(
    u?.enabled === true &&
      ["WAREHOUSE", "SHELTER", "VOLUNTEER"].includes(u.role) &&
      u.actorRef &&
      (u.role !== "SHELTER" || u.siteId),
    403,
    "FORBIDDEN",
  );
  return { ...u, sub } as Actor;
}
// Discover pointers, then reread their complete graph at one transactional instant.
export async function graph(db: Store, actor: Actor, c: Command) {
  const keys = new Set(["WH"]);
  if (c.tripId) keys.add("TRIP#" + c.tripId);
  if (c.orderId) keys.add("ORDER#" + c.orderId);
  if (actor.role === "VOLUNTEER") keys.add("SLOT#" + actor.sub);
  if (actor.siteId) keys.add("ACTIVE#" + actor.siteId);
  const ranking = ["allocate", "preview", "reroute", "candidates"].includes(
    c.op,
  );
  for (let attempt = 0; attempt < 8; attempt++) {
    const size = keys.size,
      r = await db.read([...keys]);
    check(r.WH, 503, "UNAVAILABLE");
    if (ranking) {
      const ids: string[] = r.WH.waitingIds;
      check(
        ids.length <= 20 && new Set(ids).size === ids.length,
        503,
        "INVALID_QUEUE",
      );
      for (const id of ids) keys.add("ORDER#" + id);
    }
    const orders = group(r, "ORDER"),
      trips = group(r, "TRIP");
    for (const o of Object.values(orders)) {
      keys.add("ACTIVE#" + o.siteId);
      if (o.status === "ASSIGNED" && o.tripId) keys.add("TRIP#" + o.tripId);
    }
    for (const t of Object.values(trips)) {
      keys.add("ORDER#" + t.orderId);
      if (t.driver) {
        keys.add("SLOT#" + t.driver);
        keys.add("USER#" + t.driver);
      }
    }
    if (size !== keys.size) continue;
    if (ranking)
      for (const id of r.WH.waitingIds) {
        const o = orders[id];
        check(
          o?.id === id &&
            o.status === "WAITING" &&
            r["ACTIVE#" + o.siteId]?.orderId === id,
          503,
          "INVALID_QUEUE",
        );
      }
    if (c.tripId) check(trips[c.tripId]?.id === c.tripId, 404, "NOT_FOUND");
    if (c.orderId) check(orders[c.orderId]?.id === c.orderId, 404, "NOT_FOUND");
    return r;
  }
  throw new Failure(409, "QUEUE_CHANGED");
}
// UTC calendar seconds sort lexically. Trailing zeros do not change an instant.
// Keep the complete fractional suffix, just as the domain does.
function timeKey(value: unknown, client = false) {
  const match =
    typeof value === "string" &&
    /^(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d)(?:\.(\d+))?Z$/.exec(value);
  const seconds = match ? Date.parse(match[1] + "Z") : NaN;
  check(
    match &&
      Number.isFinite(seconds) &&
      new Date(seconds).toISOString().slice(0, 19) === match[1],
    client ? 400 : 503,
    client ? "INVALID_FIELDS" : "INVALID_SNAPSHOT",
  );
  return match[1] + "." + (match[2] ?? "").replace(/0+$/, "");
}
export function compareUtc(a: unknown, b: unknown, client = false) {
  const left = timeKey(a, client),
    right = timeKey(b);
  return left === right ? 0 : left < right ? -1 : 1;
}
export const live = (t: Row, o: Row, now: string) =>
  t.state !== "CLAIMED" ||
  (compareUtc(t.expiresAt, now) > 0 && compareUtc(o.receiveBy, now) > 0);
