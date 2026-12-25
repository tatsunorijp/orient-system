import { userRoles } from "../packages/access/roles.ts";
import { role } from "../packages/contracts/access.ts";
import { staff } from "../packages/database/schema.ts";
import {
  lifetimeSeconds,
  maxFailures,
} from "../apps/api/src/modules/access/domain/policy.ts";
import { expect, test } from "vitest";
import { resetPassword } from "../apps/api/src/modules/access/operator.ts";
import {
  authFor,
  issue,
} from "../apps/api/src/modules/access/infrastructure/auth.ts";
import { recordFailure } from "../apps/api/src/modules/access/infrastructure/login.ts";
import {
  server,
  db,
  env,
  me,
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

test("concurrent failures lock even an owner and reset is the only unlock", async () => {
  const owner = await create("locked", "owner"),
    admin = await create("helper", "admin");
  const a = await cookieFor(owner.email),
    b = await cookieFor(owner.email),
    other = await cookieFor(admin.email);
  const fail = () => login(owner.email, "incorrect");
  expect(await json(await fail())).toEqual(generic);
  expect((await state(owner.id))?.failed_login_attempts).toBe(1);
  await cookieFor(owner.email);
  expect((await state(owner.id))?.failed_login_attempts).toBe(0);
  for (let i = 1; i <= 8; i++) {
    expect(await json(await fail())).toEqual(generic);
    expect(await state(owner.id)).toMatchObject({
      is_active: 1,
      failed_login_attempts: i,
    });
  }
  // Consume each body as its request resolves, keeping the three writes concurrent.
  const requestIds = await Promise.all(
    [fail(), fail(), fail()].map(async (pending) => {
      const response = await pending;
      expect(response.status).toBe(401);
      expect(await json(response)).toEqual(generic);
      return response.headers.get("x-request-id");
    }),
  );
  expect(await state(owner.id)).toMatchObject({
    failed_login_attempts: 10,
    is_active: 0,
    locked_at: expect.any(Number),
  });
  const lock = await db
    .prepare(
      "SELECT request_id FROM audit_logs WHERE resource_id=? AND action='account.locked'",
    )
    .bind(owner.id)
    .first("request_id");
  expect(requestIds).toContain(lock);
  expect(await json(await login(owner.email))).toEqual(generic);
  await error(
    await patch(target(owner.id), { isActive: true }, other),
    409,
    "ACCOUNT_LOCKED",
  );
  await error(await session(a), 401, "UNAUTHENTICATED");
  const recovery = await resetPassword(db, {
    email: owner.email,
    password: "123456",
  });
  expect(
    await db
      .prepare(
        "SELECT resource_id FROM audit_logs WHERE action='password.reset' AND request_id=?",
      )
      .bind(recovery.requestId)
      .first("resource_id"),
  ).toBe(owner.id);
  expect(await state(owner.id)).toMatchObject({
    failed_login_attempts: 0,
    is_active: 1,
    locked_at: null,
  });
  await error(await session(b), 401, "UNAUTHENTICATED");
  expect(await json(await login(owner.email))).toEqual(generic);
  await cookieFor(owner.email, "123456");
}, 30000);

test("a credential change discards in-flight attempts and old sessions", async () => {
  const { email, id } = await create("race");
  const a = await cookieFor(email),
    b = await cookieFor(email);
  const attempt = {
    subject: String((await state(id))?.auth_subject),
    version: 0,
  };
  const stale = authFor(env, attempt);
  await expect(
    resetPassword(db, { email, password: "12345" }),
  ).rejects.toThrow();
  await expect(create("short", "user", "12345")).rejects.toThrow();
  expect((await info(a)).user.id).toBe(id);
  await resetPassword(db, { email, password: "123456" });
  await recordFailure(db, attempt);
  // Even correct credentials cannot issue a cookie against the old access version.
  expect(await issue(env, { email, password: "123456" }, attempt)).toBeNull();
  await expect(
    (await stale.$context).internalAdapter.createSession(attempt.subject),
  ).rejects.toThrow();
  expect((await state(id))?.failed_login_attempts).toBe(0);
  for (const cookie of [a, b])
    await error(await session(cookie), 401, "UNAUTHENTICATED");
  expect((await login(email)).status).toBe(401);
  await cookieFor(email, "123456");
});

test("audit failure rolls back changes, dependency failures deny access, logs exclude secrets", async () => {
  const { email, id } = await create("audit");
  const cookie = await cookieFor(email);
  await db
    .prepare(
      "CREATE TRIGGER fail_audit BEFORE INSERT ON audit_logs BEGIN SELECT RAISE(ABORT, 'test failure'); END",
    )
    .run();
  try {
    await error(
      await patch(me, { name: "Denied" }, cookie),
      503,
      "SERVICE_UNAVAILABLE",
    );
    await expect(
      resetPassword(db, { email, password: "123456" }),
    ).rejects.toThrow();
    await expect(create("rollback")).rejects.toThrow();
    await db
      .prepare("UPDATE staff_users SET failed_login_attempts=9 WHERE id=?")
      .bind(id)
      .run();
    await error(await login(email, "incorrect"), 503, "SERVICE_UNAVAILABLE");
    expect(await state(id)).toMatchObject({
      is_active: 1,
      failed_login_attempts: 9,
      locked_at: null,
    });
    expect((await info(cookie)).user.name).toBe("Alex");
    expect((await state(id))?.access_version).toBe(0);
  } finally {
    await db.prepare("DROP TRIGGER fail_audit").run();
  }
  await create("rollback");
  await db
    .prepare("ALTER TABLE auth_sessions RENAME TO unavailable_sessions")
    .run();
  try {
    await error(await session(cookie), 503, "SERVICE_UNAVAILABLE");
  } finally {
    await db
      .prepare("ALTER TABLE unavailable_sessions RENAME TO auth_sessions")
      .run();
  }
  const logs = JSON.stringify(server.getLogs());
  for (const value of [
    email,
    cookie,
    "incorrect",
    "auth_sessions",
    "test failure",
    "BETTER_AUTH_SECRET",
  ])
    expect(logs).not.toContain(value);
});

test("password verification failures are persisted across independent auth contexts", async () => {
  const { email, id } = await create("contexts");
  const attempt = {
    subject: String((await state(id))?.auth_subject),
    version: 0,
  };
  for (let i = 1; i <= 9; i++) {
    const auth = authFor(env, attempt);
    await expect(
      auth.api.signInEmail({ body: { email, password: "wrong" } }),
    ).rejects.toThrow();
    expect(await state(id)).toMatchObject({
      is_active: 1,
      failed_login_attempts: i,
    });
  }
  await cookieFor(email);
  expect((await state(id))?.failed_login_attempts).toBe(0);
});

test("D1 constraints enforce the same lifetime and lock threshold as the domain", async () => {
  const { id, email } = await create("constraints");
  await cookieFor(email);
  const subject = (await state(id))!.auth_subject;
  const setLifetime = (ms: number) =>
    db
      .prepare(
        "UPDATE auth_sessions SET expires_at=created_at+? WHERE user_id=?",
      )
      .bind(ms, subject)
      .run();
  await setLifetime(lifetimeSeconds * 1000);
  await expect(setLifetime(lifetimeSeconds * 1000 + 1)).rejects.toThrow(
    "absolute_lifetime",
  );
  const attempts = (count: number) =>
    db
      .prepare("UPDATE staff_users SET failed_login_attempts=? WHERE id=?")
      .bind(count, id)
      .run();
  await attempts(maxFailures - 1);
  await expect(attempts(maxFailures)).rejects.toThrow("lock_state");
  await db
    .prepare(
      "UPDATE staff_users SET is_active=0, failed_login_attempts=?, locked_at=updated_at WHERE id=?",
    )
    .bind(maxFailures, id)
    .run();
  await expect(attempts(maxFailures + 1)).rejects.toThrow("lock_state");
});

test("role definitions match the API, Drizzle metadata and migrated D1 constraint", async () => {
  expect(role.options).toEqual(userRoles);
  expect(staff.role.enumValues).toEqual(userRoles);
  const sql = await db
    .prepare(
      "SELECT sql FROM sqlite_schema WHERE type='table' AND name='staff_users'",
    )
    .first<string>("sql");
  const values = sql?.match(/"staff_role" CHECK\(.*? IN \(([^)]+)\)/)?.[1];
  expect(
    values?.split(",").map((value) => value.trim().replaceAll("'", "")),
  ).toEqual(userRoles);
  const { id } = await create("roles");
  await expect(
    db
      .prepare("UPDATE staff_users SET role='unknown' WHERE id=?")
      .bind(id)
      .run(),
  ).rejects.toThrow("staff_role");
});
