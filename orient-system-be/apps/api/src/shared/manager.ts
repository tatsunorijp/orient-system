import { OperationFailure } from "./failure.ts";
import type { MiddlewareHandler } from "hono";
import { bodyLimit } from "hono/body-limit";
import { cors } from "hono/cors";
import { HttpError, type AppEnv } from "./http.ts";
import type { Bindings } from "../env.ts";
import type { ActorContext } from "../modules/access/index.ts";

const managerOrigin: MiddlewareHandler<AppEnv> = async (c, next) => {
  c.header("Cache-Control", "no-store");
  const { API_ORIGIN, MANAGER_ORIGIN, BETTER_AUTH_SECRET } = c.env;
  if (
    !c.env.DB ||
    !BETTER_AUTH_SECRET ||
    BETTER_AUTH_SECRET.length < 32 ||
    ![API_ORIGIN, MANAGER_ORIGIN].every(
      (s) =>
        s?.startsWith("https://") && URL.canParse(s) && new URL(s).origin === s,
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
  return cors({
    origin: MANAGER_ORIGIN,
    credentials: true,
    allowMethods: ["GET", "POST", "PATCH", "PUT", "DELETE"],
    allowHeaders: ["Content-Type"],
    exposeHeaders: ["X-Request-Id", "Retry-After"],
  })(c, next);
};

export const managerPolicy = [
  managerOrigin,
  bodyLimit({
    maxSize: 8192,
    onError: () => {
      throw new HttpError("FILE_TOO_LARGE");
    },
  }),
] as const;

export function requireSession(
  authenticate: (env: Bindings, headers: Headers) => Promise<ActorContext>,
): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    c.set("actor", await authenticate(c.env, c.req.raw.headers));
    await next();
  };
}
