import type { Context } from "hono";
import { HttpError, requireActor, type AppEnv } from "../../../shared/http.ts";
import type { Snapshot, WriteContext } from "../application/write.ts";
import { parseKey } from "../domain/request.ts";

export function writeContext(c: Context<AppEnv>): WriteContext {
  return {
    actor: requireActor(c),
    key: parseKey(c.req.raw.headers.get("Idempotency-Key")),
    requestId: c.get("requestId"),
  };
}

export function writeResponse(c: Context<AppEnv>, result: Snapshot) {
  c.header("Cache-Control", "no-store");
  if (result.status === 204) return c.body(null, 204);
  c.header("Content-Type", "application/json; charset=UTF-8");
  return c.body(result.body, result.status);
}

// Pass this result to the operation's strict query schema before hashing.
export function writeQuery(c: Context<AppEnv>) {
  const fields = new URL(c.req.url).searchParams;
  const seen = new Set<string>();
  for (const key of fields.keys()) {
    if (seen.has(key)) throw new HttpError("VALIDATION_ERROR");
    seen.add(key);
  }
  return Object.fromEntries(fields);
}
