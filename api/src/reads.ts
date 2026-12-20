import type { Actor, Command, Domain } from "../../shared/contract";
import { check, compareUtc, graph, group, live, snapshot, utc } from "./core";
import type { Store, Row, Rows } from "./store";
const pick = (obj: Row, fields: string) =>
  Object.fromEntries(
    fields
      .split(" ")
      .filter((k) => obj[k] !== undefined)
      .map((k) => [k, obj[k]]),
  );
function card(r: Rows, t: Row, a: Actor, now: string) {
  const o = r["ORDER#" + t.orderId],
    d = r["SITE#" + t.destinationId],
    w = r["SITE#MAIN"];
  if (!o || !w || !d) return;
  const holder =
    a.role === "VOLUNTEER" &&
    a.sub === t.driver &&
    r["SLOT#" + a.sub]?.tripId === t.id &&
    live(t, o, now) &&
    ["CLAIMED", "REVIEW", "IN_TRANSIT", "RETURNING"].includes(t.state);
  if (
    a.role === "VOLUNTEER" &&
    !holder &&
    !(t.state === "RESERVED" && compareUtc(o.receiveBy, now) > 0)
  )
    return;
  if (a.role === "SHELTER" && a.siteId !== t.destinationId) return;
  const result: Row = {
    ...pick(
      t,
      "id orderId destinationId quantity state version expiresAt routeRevision ackRouteRevision",
    ),
    receiveBy: o.receiveBy,
    destinationName: d.name,
    area: d.area,
    originName: w.name,
    originArea: w.area,
  };
  if (a.role === "WAREHOUSE" || holder) {
    result.driverRef = r["USER#" + t.driver]?.actorRef;
    result.issue = t.issue;
  }
  if (holder) {
    // Custody outlasts navigation permission during review and after cutoff.
    if (
      t.state === "RETURNING" ||
      (t.state === "CLAIMED" && r.WH.paused === false)
    )
      result.pickupAddress = w.address;
    result.contact = w.contact;
    if (
      t.state === "IN_TRANSIT" &&
      o.siteId === t.destinationId &&
      o.tripId === t.id &&
      o.status === "ASSIGNED" &&
      Number.isSafeInteger(t.routeRevision) &&
      t.routeRevision === t.ackRouteRevision &&
      compareUtc(o.receiveBy, now) > 0
    )
      result.address = d.address;
  }
  return result;
}
export async function query(db: Store, domain: Domain, a: Actor, c: Command) {
  const { op, tripId, orderId } = c;
  if (op === "me")
    return { ...pick(a, "role siteId actorRef"), serverTime: utc() };
  if (op === "board") {
    const r: Rows = await db.read(["WH", "SLOT#" + a.sub]);
    for (const prefix of ["ORDER#", "TRIP#", "SITE#"])
      Object.assign(r, await db.list(prefix));
    const now = utc(),
      trips: Row[] = [];
    for (const entry of Object.values(group(r, "TRIP"))) {
      if (a.role === "SHELTER" && entry.destinationId !== a.siteId) continue;
      if (
        a.role === "VOLUNTEER" &&
        entry.driver !== a.sub &&
        entry.state !== "RESERVED"
      )
        continue;
      // Recheck all potentially sensitive cards against current links.
      const fresh =
        a.role === "WAREHOUSE" && !entry.driver
          ? r
          : {
              ...Object.fromEntries(
                Object.entries(r).filter(([k]) => k.startsWith("SITE#")),
              ),
              ...(await graph(db, a, {
                op: "trip",
                body: {},
                tripId: entry.id,
              })),
            };
      const t = fresh["TRIP#" + entry.id];

      const view = card(fresh, t, a, utc());
      if (view) trips.push(view);
    }
    return {
      role: a.role,
      serverTime: now,
      paused: r.WH.paused,
      wh: a.role === "WAREHOUSE" ? r.WH : undefined,
      orders: Object.values(group(r, "ORDER")).filter(
        (o) =>
          a.role === "WAREHOUSE" ||
          (a.role === "SHELTER" && o.siteId === a.siteId),
      ),
      trips,
      slotTripId:
        a.role === "VOLUNTEER"
          ? trips.find((t) => t.driverRef === a.actorRef)?.id
          : undefined,
    };
  }
  const rows = await graph(db, a, c),
    state = snapshot(rows),
    now = utc();
  if (op === "order") {
    const o = state.orders[orderId!];
    check(
      a.role === "WAREHOUSE" || (a.role === "SHELTER" && a.siteId === o.siteId),
      404,
      "NOT_FOUND",
    );
    return o;
  }
  if (op === "preview") return domain.preview(state, now);
  const t = state.trips[tripId!];
  if (op === "candidates") {
    check(t.state === "REVIEW");
    return {
      queueVersion: state.wh.version,
      orderIds: domain.candidates(state, t.id, now),
    };
  }
  if (op === "events") {
    const start = Number(c.body.cursor ?? 0);
    check(Number.isSafeInteger(start) && start >= 0, 400, "INVALID_CURSOR");
    const items = Object.values(await db.list("EVT#"))
      .flatMap((e) => (e.timeline?.[t.id] ? [e.timeline[t.id]] : []))
      .sort((x, y) => x.version - y.version);
    return {
      items: items
        .slice(start, start + 25)
        .map((e) =>
          pick(e, "eventId at op role tripId routeRevision quantity reason"),
        ),
      nextCursor: items.length > start + 25 ? String(start + 25) : undefined,
    };
  }
  const view = card(
    { ...rows, ...(await db.read(["SITE#MAIN", "SITE#" + t.destinationId])) },
    t,
    a,
    utc(),
  );
  check(
    view && (a.role !== "VOLUNTEER" || view.driverRef === a.actorRef),
    404,
    "NOT_FOUND",
  );
  return view;
}
