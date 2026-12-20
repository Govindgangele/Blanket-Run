import { randomUUID } from "node:crypto";
import { Ajv } from "ajv";
import formats from "ajv-formats";
import spec from "../../shared/openapi.json";
import type { Domain, Command } from "../../shared/contract";
import * as domain from "../../domain/index";
import { Dynamo, env, type Store, type Row } from "./store";
import { check, member, Failure } from "./core";
import { query } from "./reads";
import { run } from "./write";
const ajv = new Ajv({ strict: false });
formats(ajv);
const routes = Object.entries(spec.paths).flatMap(([path, methods]) =>
  Object.entries(methods).map(([method, def]: [string, Row]) => ({
    method: method.toUpperCase(),
    op: def.operationId as string,
    regex: new RegExp(
      "^/api" + path.replace(/\{(\w+)\}/g, "(?<$1>[A-Za-z0-9_-]{1,64})") + "$",
    ),
    validate: def.requestBody
      ? ajv.compile(def.requestBody.content["application/json"].schema)
      : null,
  })),
);
const access: Record<string, string[]> = {
  WAREHOUSE: [
    "preview",
    "events",
    "candidates",
    "stock",
    "pause",
    "allocate",
    "release",
    "pickup",
    "resume",
    "reroute",
    "start-return",
    "confirm-return",
    "report",
    "order",
  ],
  VOLUNTEER: ["claim", "unclaim", "acknowledge", "report"],
  SHELTER: [
    "order",
    "createOrder",
    "editOrder",
    "cancelOrder",
    "receive",
    "report",
  ],
};
export function createApi(
  db: Store,
  d: Domain,
  client: string,
  origin: string,
) {
  return async (event: Row) => {
    const start = Date.now(),
      gatewayId = event.requestContext?.requestId,
      requestId =
        typeof gatewayId === "string" &&
        /^[a-zA-Z0-9_-]{1,126}={0,2}$/.test(gatewayId)
          ? gatewayId
          : randomUUID(),
      log: Row = { requestId };
    function send(statusCode: number, data: Row) {
      console.log(
        JSON.stringify({
          ...log,
          statusCode,
          outcome: data.code ?? "OK",
          durationMs: Date.now() - start,
        }),
      );
      return {
        statusCode,
        headers: {
          "X-Request-Id": requestId,
          "Cache-Control": "no-store",
          "Content-Type": "application/json",
          "Access-Control-Allow-Origin": origin,
        },
        body: JSON.stringify(data),
      };
    }
    try {
      const ctx = event.requestContext,
        claims = ctx?.authorizer?.jwt?.claims;
      check(
        claims?.token_use === "access" &&
          claims.client_id === client &&
          Number(claims.exp) * 1000 > Date.now() &&
          typeof claims.sub === "string" &&
          /^[A-Za-z0-9_-]+$/.test(claims.sub) &&
          claims.sub !== "SYSTEM",
        401,
        "UNAUTHORIZED",
      );
      const route = routes.find(
        (r) => r.method === ctx.http.method && r.regex.test(event.rawPath),
      );
      check(route, 404, "NOT_FOUND");
      const { op, regex, validate } = route;
      const { tripId, orderId } = regex.exec(event.rawPath)!.groups ?? {};
      log.operation = op;
      log.tripId = tripId;
      const a = await member(db, claims.sub);
      log.actorRef = a.actorRef;
      check(
        ["me", "board", "trip"].includes(op) || access[a.role]?.includes(op),
        403,
        "FORBIDDEN",
      );
      const params = event.queryStringParameters ?? {};
      check(
        Object.keys(params).every((k) => op === "events" && k === "cursor"),
        400,
        "BAD_QUERY",
      );
      const c: Command = { op, tripId, orderId, body: params };
      if (!validate) return send(200, await query(db, d, a, c));
      const key =
        event.headers?.["idempotency-key"] ??
        event.headers?.["Idempotency-Key"];
      check(
        typeof key === "string" &&
          /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(key),
        400,
        "INVALID_KEY",
      );
      try {
        c.body = JSON.parse(
          event.isBase64Encoded
            ? Buffer.from(event.body, "base64").toString()
            : event.body,
        );
      } catch {
        throw new Failure(400, "INVALID_JSON");
      }
      check(
        validate(c.body) &&
          Object.values(c.body).every(
            (v) => typeof v !== "number" || Number.isSafeInteger(v),
          ),
        400,
        "INVALID_FIELDS",
      );
      const b = c.body;
      if (b.reason !== undefined || b.urgency === "URGENT")
        check(
          typeof b.reason === "string" && b.reason.trim(),
          400,
          "INVALID_REASON",
        );
      log.version = b.expectedVersion;
      const result = await run(db, d, a, c, key.toLowerCase());
      log.replay = result.replay;
      return send(result.status, result.data);
    } catch (e) {
      const f = e instanceof Failure ? e : new Failure(503, "UNAVAILABLE");
      return send(f.status, {
        code: f.code,
        message:
          f.code === "DUPLICATE_REFERENCE"
            ? "This stock reference has already been used."
            : f.code.replaceAll("_", " "),
        retryable: f.status >= 500 || f.status === 429,
      });
    }
  };
}
let api: ReturnType<typeof createApi>;
export const handler = (event: Row) =>
  (api ??= createApi(
    new Dynamo(),
    domain,
    env("APP_CLIENT_ID"),
    env("ALLOWED_ORIGIN"),
  ))(event);
