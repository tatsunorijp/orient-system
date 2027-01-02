import { OperationFailure } from "./failure.ts";
import type { MiddlewareHandler } from "hono";
import { bodyLimit } from "hono/body-limit";
import { cors } from "hono/cors";
import { HttpError, type AppEnv } from "./http.ts";
import type { Bindings } from "../env.ts";
import type { ActorContext } from "../modules/access/index.ts";

export const maxManagerBodyBytes = 8192;

export function managerPolicy(
  keyed?: (path: string, method: string) => boolean,
  mediaPath?: string,
) {
  const managerOrigin: MiddlewareHandler<AppEnv> = async (c, next) => {
    c.header("Cache-Control", "no-store");
    const { API_ORIGIN, MANAGER_ORIGIN, BETTER_AUTH_SECRET } = c.env;
    if (
      !c.env.DB ||
      !BETTER_AUTH_SECRET ||
      BETTER_AUTH_SECRET.length < 32 ||
      ![API_ORIGIN, MANAGER_ORIGIN].every(
        (s) =>
          s?.startsWith("https://") &&
          URL.canParse(s) &&
          new URL(s).origin === s,
      ) ||
      new URL(c.req.url).origin !== API_ORIGIN
    )
      throw new OperationFailure("configuration");
    const origin = c.req.header("Origin");
    if (
      (origin !== undefined || c.req.method !== "GET") &&
      origin !== MANAGER_ORIGIN
    )
      throw new HttpError("CSRF_INVALID");
    const method = c.req.header("Access-Control-Request-Method");
    const allowKey =
      c.req.method === "OPTIONS" && method && keyed?.(c.req.path, method);
    if (c.req.method === "OPTIONS")
      c.header("Vary", "Access-Control-Request-Method", { append: true });
    return cors({
      origin: MANAGER_ORIGIN,
      credentials: true,
      allowMethods: allowKey
        ? [method]
        : ["GET", "POST", "PATCH", "PUT", "DELETE"],
      allowHeaders: allowKey
        ? ["Content-Type", "Idempotency-Key"]
        : ["Content-Type"],
      exposeHeaders: ["X-Request-Id", "Retry-After"],
    })(c, next);
  };

  const limit = bodyLimit({
    maxSize: maxManagerBodyBytes,
    onError: () => {
      throw new HttpError("FILE_TOO_LARGE");
    },
  });
  const bounded: MiddlewareHandler<AppEnv> = async (c, next) => {
    const { method, path, raw } = c.req;
    if (method === "POST" && mediaPath === path) return next();
    // Hono buffers unknown-length streams and rebuilds the Request. Media
    // detail routes enforce a zero-byte limit without rebuilding the body.
    if (
      mediaPath &&
      (method === "DELETE" || method === "GET") &&
      path.slice(0, path.lastIndexOf("/")) === mediaPath &&
      raw.body
    ) {
      try {
        if (Number(c.req.header("Content-Length")) > maxManagerBodyBytes)
          throw new HttpError("FILE_TOO_LARGE");
        await next();
      } finally {
        // A policy or query rejection can precede the route's reader.
        if (!raw.bodyUsed) void raw.body.cancel().catch(() => {});
      }
      return;
    }
    return limit(c, next);
  };
  return [managerOrigin, bounded] as const;
}

export function requireSession(
  authenticate: (env: Bindings, headers: Headers) => Promise<ActorContext>,
): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    c.set("actor", await authenticate(c.env, c.req.raw.headers));
    await next();
  };
}
