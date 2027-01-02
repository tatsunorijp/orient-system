import { OperationFailure, type FailureCategory } from "./failure.ts";
import type { Context, MiddlewareHandler } from "hono";
import { routePath } from "hono/route";
import type { z } from "zod";
import {
  errors,
  type ErrorCode,
} from "../../../../packages/contracts/errors.ts";
import type { Bindings } from "../env.ts";
import type { ActorContext } from "../modules/access/index.ts";

export type AppEnv = {
  Bindings: Bindings;
  Variables: {
    requestId: string;
    actor?: ActorContext;
    failure?: FailureCategory | ErrorCode | "INVALID_EMAIL_OR_PASSWORD";
    compensation?: "session_compensation";
  };
};

export class HttpError extends Error {
  readonly code: ErrorCode;
  constructor(code: ErrorCode) {
    super(code);
    this.code = code;
  }
}

export function requireActor(c: Context<AppEnv>): ActorContext {
  const actor = c.get("actor");
  if (!actor) throw new HttpError("UNAUTHENTICATED");
  return actor;
}

export const observeRequest: MiddlewareHandler<AppEnv> = async (c, next) => {
  const requestId = crypto.randomUUID();
  const start = Date.now();
  c.set("requestId", requestId);
  c.header("X-Request-Id", requestId);
  c.header("X-Content-Type-Options", "nosniff");
  c.header(
    "Content-Security-Policy",
    "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
  );
  c.header("Referrer-Policy", "no-referrer");
  c.header("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  if (c.env.ENVIRONMENT !== "local" && c.req.url.startsWith("https://"))
    c.header("Strict-Transport-Security", "max-age=86400");
  // Downstream errors, including rejected configuration, reach onError before next resolves.
  await next();
  const entry = {
    requestId,
    instance: c.env.INSTANCE,
    action: routePath(c, -1),
    method: c.req.method,
    status: c.res.status,
    durationMs: Date.now() - start,
    failure: c.get("failure"),
    compensation: c.get("compensation"),
  };
  if (entry.status >= 500 || entry.compensation) console.error(entry);
  else console.info(entry);
};

export function errorResponse(
  c: Context<AppEnv>,
  code: ErrorCode,
  error?: Error,
) {
  const [status, message] = errors[code];
  c.set(
    "failure",
    status === 503
      ? error instanceof OperationFailure
        ? error.category
        : "unexpected"
      : code,
  );
  c.header("Cache-Control", "no-store");
  if (code === "RATE_LIMITED")
    c.header("Retry-After", String(60 - (Math.floor(Date.now() / 1000) % 60)));
  return c.json(
    { error: { code, message, requestId: c.get("requestId") } },
    status,
  );
}

export async function parseJson<T>(
  c: Context<AppEnv>,
  schema: z.ZodType<T>,
  text?: string,
) {
  if (
    c.req.header("Content-Type")?.split(";")[0].trim().toLowerCase() !==
    "application/json"
  )
    throw new HttpError("UNSUPPORTED_MEDIA_TYPE");
  let body: unknown;
  try {
    body = text === undefined ? await c.req.json() : JSON.parse(text);
  } catch {
    throw new HttpError("INVALID_JSON");
  }
  const result = schema.safeParse(body);
  if (!result.success) throw new HttpError("VALIDATION_ERROR");
  return result.data;
}
