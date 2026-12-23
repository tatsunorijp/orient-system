import { routePath } from "hono/route";
import { Hono, type Context } from "hono";
import { bodyLimit } from "hono/body-limit";
import { cors } from "hono/cors";
import { z } from "zod";
import {
  credentials,
  editMe,
  editUser,
  errors,
  userId,
} from "../../../../../../packages/contracts/access.ts";
import { editProfile } from "../application/edit.ts";
import { AccessError, type ActorContext, policy } from "../domain/policy.ts";
import { limitLogin, signIn, signOut } from "../infrastructure/auth.ts";
import { authenticate, profiles } from "../infrastructure/profiles.ts";
import type { Bindings } from "../../../env.ts";

type Env = {
  Bindings: Bindings;
  Variables: { requestId: string; actor: ActorContext };
};
const app = new Hono<Env>();

app.onError((error, c) => {
  const code =
    error instanceof AccessError ? error.code : "SERVICE_UNAVAILABLE";
  const [status, message] = errors[code];
  if (code === "RATE_LIMITED")
    c.header("Retry-After", String(60 - (Math.floor(Date.now() / 1000) % 60)));
  return c.json(
    { error: { code, message, requestId: c.get("requestId") } },
    status,
  );
});
app.notFound(() => {
  throw new AccessError("NOT_FOUND");
});

app.use("*", async (c, next) => {
  const requestId = crypto.randomUUID();
  c.set("requestId", requestId);
  const start = Date.now();
  c.header("Cache-Control", "no-store");
  c.header("X-Request-Id", requestId);
  c.header("X-Content-Type-Options", "nosniff");
  const { API_ORIGIN, MANAGER_ORIGIN, BETTER_AUTH_SECRET } = c.env;
  if (
    !BETTER_AUTH_SECRET ||
    BETTER_AUTH_SECRET.length < 32 ||
    ![API_ORIGIN, MANAGER_ORIGIN].every(
      (s) => s?.startsWith("https://") && new URL(s).origin === s,
    ) ||
    new URL(c.req.url).origin !== API_ORIGIN
  )
    throw new AccessError("SERVICE_UNAVAILABLE");
  await next();
  console.info({
    requestId,
    instance: c.env.INSTANCE,
    action: routePath(c, -1),
    method: c.req.method,
    status: c.res.status,
    durationMs: Date.now() - start,
  });
});
app.use("*", async (c, next) => {
  const origin = c.req.header("Origin");
  if ((origin || c.req.method !== "GET") && origin !== c.env.MANAGER_ORIGIN)
    throw new AccessError("CSRF_INVALID");
  return cors({
    origin: c.env.MANAGER_ORIGIN,
    credentials: true,
    allowMethods: ["GET", "POST", "PATCH"],
    allowHeaders: ["Content-Type"],
  })(c, next);
});
app.use(
  "*",
  bodyLimit({
    maxSize: 8192,
    onError: () => {
      throw new AccessError("FILE_TOO_LARGE");
    },
  }),
);

async function parse<T>(c: Context<Env>, schema: z.ZodType<T>) {
  if (
    c.req.header("Content-Type")?.split(";")[0].trim().toLowerCase() !==
    "application/json"
  )
    throw new AccessError("UNSUPPORTED_MEDIA_TYPE");
  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    throw new AccessError("INVALID_JSON");
  }
  const result = schema.safeParse(body);
  if (!result.success) throw new AccessError("VALIDATION_ERROR");
  return result.data;
}

app.post("/api/auth/sign-in/email", async (c) => {
  await limitLogin(c.env.DB, c.req.header("CF-Connecting-IP") ?? "local");
  return signIn(c.env, await parse(c, credentials), c.get("requestId"));
});

app.post("/api/auth/sign-out", async (c) => {
  const headers = c.req.raw.headers;
  const actor = await authenticate(c.env, headers);
  return signOut(c.env, headers, actor.sessionId);
});

app.use("/api/v1/admin/*", async (c, next) => {
  c.set("actor", await authenticate(c.env, c.req.raw.headers));
  await next();
});
app.get("/api/v1/admin/session", (c) => {
  const { user, expiresAt } = c.get("actor");
  return c.json({
    data: { user, expiresAt: new Date(expiresAt).toISOString() },
  });
});
app.patch("/api/v1/admin/users/me", async (c) => {
  const data = await editProfile(
    profiles(c.env.DB),
    policy,
    c.get("actor"),
    "me",
    await parse(c, editMe),
    c.get("requestId"),
  );
  return c.json({ data });
});
app.patch("/api/v1/admin/users/:id", async (c) => {
  const actor = c.get("actor");
  if (!policy.canManageUsers(actor)) throw new AccessError("FORBIDDEN");
  const id = userId.safeParse(c.req.param("id"));
  if (!id.success) throw new AccessError("VALIDATION_ERROR");
  const data = await editProfile(
    profiles(c.env.DB),
    policy,
    actor,
    id.data,
    await parse(c, editUser),
    c.get("requestId"),
  );
  return c.json({ data });
});

export default app;
