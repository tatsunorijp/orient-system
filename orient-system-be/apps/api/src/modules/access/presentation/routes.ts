import { Hono, type Context, type MiddlewareHandler } from "hono";
import {
  credentials,
  editMe,
  editUser,
  userId,
  userDTO,
  invalidLogin,
  signedIn,
  signedOut,
} from "../../../../../../packages/contracts/access.ts";
import type { Bindings } from "../../../env.ts";
import { HttpError, parseJson, type AppEnv } from "../../../shared/http.ts";
import type { Access } from "../application/access.ts";
import type { Profile } from "../domain/policy.ts";

function dto(user: Profile) {
  return userDTO.parse({
    ...user,
    createdAt: user.createdAt.toISOString(),
    updatedAt: user.updatedAt.toISOString(),
    lastLoginAt: user.lastLoginAt?.toISOString() ?? null,
  });
}

function setCookies(c: Context<AppEnv>, cookies: string[]) {
  for (const cookie of cookies)
    c.header("Set-Cookie", cookie, { append: true });
}

export function accessRoutes(
  resolve: (env: Bindings, headers: Headers) => Access,
  protect: MiddlewareHandler<AppEnv>,
) {
  const router = new Hono<AppEnv>();
  const operations = (c: Context<AppEnv>) => resolve(c.env, c.req.raw.headers);
  router.post("/api/auth/sign-in/email", async (c) => {
    const access = operations(c);
    if (!(await access.allowLogin(c.req.header("CF-Connecting-IP") ?? "local")))
      throw new HttpError("RATE_LIMITED");
    const cookies = await access.signIn(
      await parseJson(c, credentials),
      c.get("requestId"),
    );
    if (!cookies) return c.json(invalidLogin, 401);
    setCookies(c, cookies);
    return c.json(signedIn);
  });
  router.post("/api/auth/sign-out", protect, async (c) => {
    setCookies(c, await operations(c).signOut(c.get("actor")));
    return c.json(signedOut);
  });
  router.get("/api/v1/admin/session", (c) => {
    const { user, expiresAt } = c.get("actor");
    return c.json({
      data: { user: dto(user), expiresAt: new Date(expiresAt).toISOString() },
    });
  });
  router.patch("/api/v1/admin/users/me", async (c) => {
    const user = await operations(c).edit(
      c.get("actor"),
      "me",
      await parseJson(c, editMe),
      c.get("requestId"),
    );
    return c.json({ data: dto(user) });
  });
  router.patch("/api/v1/admin/users/:id", async (c) => {
    const access = operations(c);
    const actor = c.get("actor");
    access.requireAdministrator(actor);
    const id = userId.safeParse(c.req.param("id"));
    if (!id.success) throw new HttpError("VALIDATION_ERROR");
    const user = await access.edit(
      actor,
      id.data,
      await parseJson(c, editUser),
      c.get("requestId"),
    );
    return c.json({ data: dto(user) });
  });
  return router;
}
