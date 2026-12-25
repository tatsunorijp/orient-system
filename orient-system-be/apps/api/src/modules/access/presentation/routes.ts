import { Hono, type Context, type MiddlewareHandler } from "hono";
import {
  credentials,
  editMe,
  editUser,
  userId,
  userDTO,
  type UserDTO,
  type SessionDTO,
  invalidLogin,
  sessionResponse,
  signInResponse,
  signedOut,
} from "../../../../../../packages/contracts/access.ts";
import { OperationFailure } from "../../../shared/failure.ts";
import type { Bindings } from "../../../env.ts";
import {
  HttpError,
  parseJson,
  requireActor,
  type AppEnv,
} from "../../../shared/http.ts";
import type { Access } from "../application/access.ts";
import type { ActorContext, Profile } from "../domain/policy.ts";

function userData(user: Profile): UserDTO {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
    isActive: user.isActive,
    createdAt: user.createdAt.toISOString(),
    updatedAt: user.updatedAt.toISOString(),
    lastLoginAt: user.lastLoginAt?.toISOString() ?? null,
  };
}

function sessionData({ user, expiresAt }: ActorContext): SessionDTO {
  return { user: userData(user), expiresAt: new Date(expiresAt).toISOString() };
}

function prepareResponse(build: () => Response, cookies: string[] = []) {
  try {
    // Mutate only the local success response. A failed append must never
    // leave partial Set-Cookie headers on the shared Hono context.
    const response = build();
    for (const cookie of cookies) response.headers.append("Set-Cookie", cookie);
    return response;
  } catch {
    throw new OperationFailure("contract_serialization");
  }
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
    const result = await access.signIn(
      await parseJson(c, credentials),
      c.get("requestId"),
      (actor, cookies) =>
        prepareResponse(
          () =>
            c.json(
              signInResponse.parse({
                redirect: false,
                data: sessionData(actor),
              }),
            ),
          cookies,
        ),
      () => c.set("compensation", "session_compensation"),
    );
    if (result) return result;
    c.set("failure", invalidLogin.code);
    return c.json(invalidLogin, 401);
  });
  router.post("/api/auth/sign-out", protect, async (c) => {
    const cookies = await operations(c).signOut(requireActor(c));
    return prepareResponse(() => c.json(signedOut), cookies);
  });
  router.get("/api/v1/admin/session", (c) => {
    const actor = requireActor(c);
    return prepareResponse(() =>
      c.json(sessionResponse.parse({ data: sessionData(actor) })),
    );
  });
  router.patch("/api/v1/admin/users/me", async (c) => {
    const user = await operations(c).edit(
      requireActor(c),
      "me",
      await parseJson(c, editMe),
      c.get("requestId"),
    );
    return prepareResponse(() =>
      c.json({ data: userDTO.parse(userData(user)) }),
    );
  });
  router.patch("/api/v1/admin/users/:id", async (c) => {
    const access = operations(c);
    const actor = requireActor(c);
    access.requireAdministrator(actor);
    const id = userId.safeParse(c.req.param("id"));
    if (!id.success) throw new HttpError("VALIDATION_ERROR");
    const user = await access.edit(
      actor,
      id.data,
      await parseJson(c, editUser),
      c.get("requestId"),
    );
    return prepareResponse(() =>
      c.json({ data: userDTO.parse(userData(user)) }),
    );
  });
  return router;
}
