import { expect, test, vi } from "vitest";
import {
  createAccount,
  resetPassword,
} from "../apps/api/src/modules/access/operator.ts";
import { authFor } from "../apps/api/src/modules/access/infrastructure/auth.ts";
import { profiles } from "../apps/api/src/modules/access/infrastructure/profiles.ts";
import { createAccess } from "../apps/api/src/modules/access/index.ts";
import type { Bindings } from "../apps/api/src/env.ts";
import {
  origin,
  secret,
  server,
  db,
  env,
  migrate,
  password,
  signIn,
  me,
  current,
  target,
  login,
  session,
  patch,
  json,
  error,
  cookieFor,
  info,
  create,
  state,
  generic,
} from "./harness.ts";

const authenticate = (env: Bindings, headers: Headers) =>
  createAccess(env, headers).current();

test("permissions, protected fields, immediate role changes and deactivation", async () => {
  const admin = await create("admin", "admin"),
    owner = await create("owner", "owner"),
    user = await create("staff");
  const a = await cookieFor(admin.email),
    o = await cookieFor(owner.email),
    u = await cookieFor(user.email),
    u2 = await cookieFor(user.email);
  for (const field of [
    "role",
    "isActive",
    "email",
    "id",
    "password",
    "authSubject",
    "lockedAt",
    "failedLoginAttempts",
    "lastLoginAt",
    "createdAt",
    "updatedAt",
  ]) {
    const invalid = {
      name: "No",
      [field]: field === "email" ? user.email : "owner",
    };
    await error(await patch(me, invalid, u), 422, "VALIDATION_ERROR");
    if (!["role", "isActive"].includes(field))
      await error(
        await patch(target(user.id), invalid, a),
        422,
        "VALIDATION_ERROR",
      );
  }
  for (const invalid of [
    {},
    { role: "OWNER" },
    { name: " " },
    { isActive: "false" },
  ])
    await error(
      await patch(target(user.id), invalid, a),
      422,
      "VALIDATION_ERROR",
    );
  await error(
    await patch(target(crypto.randomUUID()), { name: "Test" }, o),
    404,
    "NOT_FOUND",
  );
  await error(
    await patch(target(admin.id), { role: "owner" }, u),
    403,
    "FORBIDDEN",
  );
  expect((await info(u)).user.name).toBe("Alex");
  expect((await patch(target(owner.id), { name: "New owner" }, a)).status).toBe(
    200,
  );
  const actor = await authenticate(env, new Headers({ cookie: a }));
  expect((await patch(target(admin.id), { role: "user" }, o)).status).toBe(200);
  await error(
    await patch(target(user.id), { name: "Denied" }, a),
    403,
    "FORBIDDEN",
  );
  await expect(
    profiles(db).update(
      actor,
      user.id,
      { name: "Denied" },
      true,
      crypto.randomUUID(),
    ),
  ).rejects.toThrow("FORBIDDEN");
  const stale = authFor(env, {
    subject: String((await state(user.id))?.auth_subject),
    version: 0,
  });
  expect((await patch(target(user.id), { isActive: false }, o)).status).toBe(
    200,
  );
  await error(await session(u), 401, "UNAUTHENTICATED");
  expect((await patch(target(user.id), { isActive: true }, o)).status).toBe(
    200,
  );
  await expect(
    (await stale.$context).internalAdapter.createSession(
      String((await state(user.id))?.auth_subject),
    ),
  ).rejects.toThrow();
  await error(await session(u2), 401, "UNAUTHENTICATED");
  expect((await patch(target(user.id), { isActive: false }, o)).status).toBe(
    200,
  );
  await resetPassword(db, { email: user.email, password: "123456" });
  expect(await json(await login(user.email, "123456"))).toEqual(generic);
  expect((await patch(target(user.id), { isActive: true }, o)).status).toBe(
    200,
  );
  for (const cookie of [u, u2])
    await error(await session(cookie), 401, "UNAUTHENTICATED");
  await cookieFor(user.email, "123456");
});

test("separate D1 bindings and secrets, competing last-owner changes and automatic lockout", async () => {
  const other = server.getWorker<Bindings>("other");
  const otherEnv = await other.getEnv();
  expect(otherEnv.BETTER_AUTH_SECRET === env.BETTER_AUTH_SECRET).toBe(false);
  const db2 = otherEnv.DB;
  await migrate(db2);
  const first = await create("shared", "owner");
  const left = await createAccount(db2, {
    email: first.email,
    name: "Left",
    password,
    role: "owner",
  });
  const right = await createAccount(db2, {
    email: "right@example.com",
    name: "Right",
    password,
    role: "owner",
  });
  const cookie = await cookieFor(first.email);
  const send = (path: string, method: string, cookie: string, body?: unknown) =>
    other.fetch("https://other.example.com" + path, {
      method,
      headers: { origin, cookie, "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  await error(await send(current, "GET", cookie), 401, "UNAUTHENTICATED");
  const sign = async (email: string) =>
    (await send(signIn, "POST", "", { email, password })).headers
      .get("set-cookie")!
      .split(";")[0];
  const a = await sign(first.email),
    b = await sign("right@example.com");
  await expect(
    authenticate(
      { ...env, BETTER_AUTH_SECRET: secret() },
      new Headers({ cookie }),
    ),
  ).rejects.toThrow("UNAUTHENTICATED");
  const results = await Promise.all([
    send(target(left), "PATCH", a, { role: "admin" }),
    send(target(right), "PATCH", b, { isActive: false }),
  ]);
  expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
  await error(
    results.find((r) => r.status === 409)!,
    409,
    "LAST_OWNER",
  );
  const remaining = results[0].ok ? right : left;
  const address = remaining === left ? first.email : "right@example.com";
  const lastCookie = remaining === left ? a : b;
  for (const body of [{ role: "user" }, { isActive: false }]) {
    await error(
      await send(target(remaining), "PATCH", lastCookie, body),
      409,
      "LAST_OWNER",
    );
  }
  for (let i = 0; i < 10; i++)
    expect(
      (await send(signIn, "POST", "", { email: address, password: "wrong" }))
        .status,
    ).toBe(401);
  const owners = () =>
    db2
      .prepare(
        "SELECT count(*) AS n FROM staff_users WHERE is_active=1 AND role='owner'",
      )
      .first("n");
  expect(await owners()).toBe(0);
  await resetPassword(db2, { email: address, password: "secure" });
  expect(await owners()).toBe(1);
  expect((await info(cookie)).user.id).toBe(first.id);
}, 30000);

test("D1 rejects a queued edit after the session deadline even with an earlier application clock", async () => {
  const { email, id } = await create("queued");
  const cookie = await cookieFor(email);
  const actor = await authenticate(env, new Headers({ cookie }));
  const expired = Date.now() - 60000;
  await db
    .prepare("UPDATE auth_sessions SET expires_at=?, created_at=? WHERE id=?")
    .bind(expired, expired - 604800000, actor.sessionId)
    .run();
  const clock = vi.spyOn(Date, "now").mockReturnValue(expired - 1);
  const requestId = crypto.randomUUID();
  try {
    await expect(
      profiles(db).update(actor, id, { name: "Too late" }, false, requestId),
    ).rejects.toThrow("FORBIDDEN");
  } finally {
    clock.mockRestore();
  }
  expect((await state(id))?.name).toBe("Alex");
  expect(
    await db
      .prepare("SELECT id FROM audit_logs WHERE request_id=?")
      .bind(requestId)
      .first(),
  ).toBeNull();
});
