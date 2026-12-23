import { readFileSync, readdirSync } from "node:fs";
import { beforeAll, afterAll, expect, test } from "vitest";
import { createTestHarness } from "wrangler";
import {
  createAccount,
  resetPassword,
} from "../infrastructure/scripts/accounts.ts";
import type { Bindings } from "../apps/api/src/env.ts";
import { sessionDTO, userDTO } from "../packages/contracts/access.ts";
import {
  authFor,
  cleanup,
  recordFailure,
} from "../apps/api/src/modules/access/infrastructure/auth.ts";
import {
  authenticate,
  profiles,
} from "../apps/api/src/modules/access/infrastructure/profiles.ts";

const origin = "https://manager.example.com",
  api = "https://api.example.com";
const secret = () => crypto.randomUUID() + crypto.randomUUID();
const server = createTestHarness({
  workers: [
    {
      configPath: "wrangler.json",
      vars: { API_ORIGIN: api, MANAGER_ORIGIN: origin },
      secrets: { BETTER_AUTH_SECRET: secret() },
    },
    {
      config: {
        name: "other",
        main: "apps/api/src/index.ts",
        compatibility_date: "2026-12-01",
        compatibility_flags: ["nodejs_compat"],
        d1_databases: [
          {
            binding: "DB",
            database_name: "other",
            database_id: crypto.randomUUID(),
          },
        ],
        vars: {
          API_ORIGIN: "https://other.example.com",
          MANAGER_ORIGIN: origin,
          BETTER_AUTH_SECRET: secret(),
          INSTANCE: "other",
          ENVIRONMENT: "local",
        },
      },
    },
  ],
});
let db: D1Database, env: Bindings;
async function migrate(db: D1Database) {
  const dir = "packages/database/migrations";
  for (const file of readdirSync(dir)
    .filter((f) => f.endsWith(".sql"))
    .sort()) {
    const statements = readFileSync(dir + "/" + file, "utf8")
      .split("--> statement-breakpoint")
      .map((s) => s.trim())
      .filter(Boolean);
    await db.batch(statements.map((s) => db.prepare(s)));
  }
}
beforeAll(async () => {
  await server.listen();
  env = await server.getWorker<Bindings>().getEnv();
  db = env.DB;
  await migrate(db);
}, 60000);
afterAll(() => server.close());

const password = "abcdef",
  signIn = "/api/auth/sign-in/email",
  me = "/api/v1/admin/users/me",
  current = "/api/v1/admin/session";
const target = (id: string) => "/api/v1/admin/users/" + id;
let source = 0;
const request = (
  path: string,
  method = "GET",
  body?: unknown,
  cookie = "",
  ip = "192.0.2." + ++source,
  from = origin,
) =>
  server.getWorker().fetch(api + path, {
    method,
    headers: {
      ...(from ? { origin: from } : {}),
      "Content-Type": "application/json",
      cookie,
      "CF-Connecting-IP": ip,
    },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
const login = (email: string, pw = password) =>
  request(signIn, "POST", { email, password: pw });
const session = (cookie: string) => request(current, "GET", undefined, cookie);
const patch = (path: string, body: unknown, cookie: string) =>
  request(path, "PATCH", body, cookie);
const json = async (res: Awaited<ReturnType<typeof request>>) =>
  JSON.parse(await res.text());
async function error(
  res: Awaited<ReturnType<typeof request>>,
  status: number,
  code: string,
) {
  const body = await json(res);
  expect(res.status, JSON.stringify(body)).toBe(status);
  expect(res.headers.get("cache-control")).toBe("no-store");
  expect(body.error).toEqual({
    code,
    message: expect.any(String),
    requestId: expect.any(String),
  });
}
async function cookieFor(email: string, pw = password) {
  const res = await login(email, pw);
  expect(await json(res)).toEqual({ redirect: false });
  expect(res.status).toBe(200);
  expect(res.headers.get("cache-control")).toBe("no-store");
  expect(res.headers.get("access-control-allow-origin")).toBe(origin);
  expect(res.headers.get("access-control-allow-credentials")).toBe("true");
  const cookie = res.headers.get("set-cookie")!;
  for (const flag of [
    "HttpOnly",
    "Secure",
    "SameSite=Lax",
    "Max-Age=604800",
    "Path=/",
  ])
    expect(cookie).toContain(flag);
  expect(cookie).not.toMatch(/domain=/i);
  return cookie.split(";")[0];
}
async function info(cookie: string) {
  const res = await session(cookie);
  expect(res.status).toBe(200);
  return sessionDTO.parse((await json(res)).data);
}
async function create(label: string, role = "user", pw = password) {
  const email = label + "@example.com";
  const id = await createAccount(db, {
    name: "Alex",
    email,
    password: pw,
    role,
  });
  return { email, id };
}
const state = (id: string) =>
  db
    .prepare("SELECT * FROM staff_users WHERE id=?")
    .bind(id)
    .first<Record<string, unknown>>();
const generic = {
  code: "INVALID_EMAIL_OR_PASSWORD",
  message: "Invalid email or password",
};

test("initial owner, normalized immutable email, independent deadlines and logout", async () => {
  const { id, email } = await create("a+tag", "owner");
  expect(id).toMatch(/^[0-9a-f-]{36}$/);
  expect(await state(id)).toMatchObject({
    is_active: 1,
    role: "owner",
    last_login_at: null,
    locked_at: null,
    failed_login_attempts: 0,
  });
  await expect(create("A+TAG", "admin", "123456")).rejects.toThrow();
  const a = await cookieFor(" A+Tag@EXAMPLE.COM ");
  const first = await info(a);
  expect(first.user).toMatchObject({ id, name: "Alex", role: "owner", email });
  expect(
    Date.parse(first.expiresAt) - Date.parse(first.user.lastLoginAt!),
  ).toBe(604800000);
  const b = await cookieFor(email);
  expect(b).not.toBe(a);
  expect((await info(b)).expiresAt).not.toBe(first.expiresAt);
  const edited = await patch(me, { name: " Sam " }, a);
  expect(userDTO.parse((await json(edited)).data).name).toBe("Sam");
  expect(
    await db
      .prepare("SELECT name FROM auth_users WHERE email=?")
      .bind(email)
      .first("name"),
  ).toBe("Sam");
  expect((await info(a)).expiresAt).toBe(first.expiresAt);
  const out = await request("/api/auth/sign-out", "POST", {}, a);
  expect(await json(out)).toEqual({ success: true });
  expect(out.headers.get("set-cookie")).toMatch(/Max-Age=0/i);
  await error(await session(a), 401, "UNAUTHENTICATED");
  expect((await info(b)).user.name).toBe("Sam");
  await error(await session(""), 401, "UNAUTHENTICATED");
  await error(
    await session(b.slice(0, -6) + "garbage"),
    401,
    "UNAUTHENTICATED",
  );
});

test("expired signed cookies are classified until cleanup, with no refresh", async () => {
  const { email, id } = await create("expired");
  const cookie = await cookieFor(email);
  const expired = Date.now() - 1000;
  await db
    .prepare(
      "UPDATE auth_sessions SET expires_at=?,created_at=? WHERE user_id=(SELECT auth_subject FROM staff_users WHERE id=?)",
    )
    .bind(expired, expired - 604800000, id)
    .run();
  await error(await session(cookie), 401, "SESSION_EXPIRED");
  await error(
    await patch(me, { name: "blocked" }, cookie),
    401,
    "SESSION_EXPIRED",
  );
  await error(await session(cookie.replace("=", "=x")), 401, "UNAUTHENTICATED");
  await cleanup(db, expired + 3600000);
  await error(await session(cookie), 401, "UNAUTHENTICATED");
});

test("unknown, deactivated, locked and missing profiles never reveal account status", async () => {
  const { id, email } = await create("inactive");
  const cookie = await cookieFor(email);
  await db
    .prepare("UPDATE staff_users SET is_active=0 WHERE id=?")
    .bind(id)
    .run();
  for (const address of [email, "unregistered@example.com"]) {
    const result = await login(address);
    expect(result.status).toBe(401);
    expect(await json(result)).toEqual(generic);
    expect(result.headers.has("set-cookie")).toBe(false);
  }
  expect((await state(id))?.failed_login_attempts).toBe(0);
  await error(await session(cookie), 401, "UNAUTHENTICATED");
  const orphan = await create("orphan");
  const prior = await cookieFor(orphan.email);
  await db.prepare("DELETE FROM staff_users WHERE id=?").bind(orphan.id).run();
  await error(await session(prior), 401, "UNAUTHENTICATED");
  expect(await json(await login(orphan.email))).toEqual(generic);
});

test("reject invalid login payloads, untrusted origins, public signup and other native routes", async () => {
  const { id, email } = await create("protected");
  for (const body of [
    { email: "username", password },
    { username: email, password },
    { email, password, role: "owner" },
    { email, password, isActive: true },
  ]) {
    await error(await request(signIn, "POST", body), 422, "VALIDATION_ERROR");
  }
  await error(await request(signIn, "POST", "{"), 400, "INVALID_JSON");
  for (const from of ["https://evil.example.com", "null", ""]) {
    const res = await request(
      signIn,
      "POST",
      { email, password },
      "",
      undefined,
      from,
    );
    expect(res.headers.has("access-control-allow-origin")).toBe(false);
    await error(res, 403, "CSRF_INVALID");
  }
  const preflight = await request(me, "OPTIONS");
  expect(preflight.status).toBe(204);
  for (const path of [
    "sign-up/email",
    "get-session",
    "reset-password",
    "update-user",
    "change-email",
    "change-password",
    "revoke-sessions",
  ]) {
    expect(
      (await request("/api/auth/" + path, "POST", { email, password })).status,
    ).toBe(404);
  }
  const ip = "198.51.100.7";
  for (let i = 0; i < 20; i++) await request(signIn, "POST", "{", "", ip);
  const limited = await request(
    signIn,
    "POST",
    { email, password: "wrong" },
    "",
    ip,
  );
  expect(limited.headers.has("retry-after")).toBe(true);
  await error(limited, 429, "RATE_LIMITED");
  expect((await state(id))?.failed_login_attempts).toBe(0);
});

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
    expect((await fail()).status).toBe(401);
    expect(await state(owner.id)).toMatchObject({
      is_active: 1,
      failed_login_attempts: i,
    });
  }
  const responses = await Promise.all([fail(), fail(), fail()]);
  for (const r of responses) expect(await json(r)).toEqual(generic);
  expect(await state(owner.id)).toMatchObject({
    failed_login_attempts: 10,
    is_active: 0,
    locked_at: expect.any(Number),
  });
  expect(await json(await login(owner.email))).toEqual(generic);
  await error(
    await patch(target(owner.id), { isActive: true }, other),
    409,
    "ACCOUNT_LOCKED",
  );
  await error(await session(a), 401, "UNAUTHENTICATED");
  await resetPassword(db, { email: owner.email, password: "123456" });
  expect(await state(owner.id)).toMatchObject({
    failed_login_attempts: 0,
    is_active: 1,
    locked_at: null,
  });
  await error(await session(b), 401, "UNAUTHENTICATED");
  expect(await json(await login(owner.email))).toEqual(generic);
  await cookieFor(owner.email, "123456");
}, 30000);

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
  await expect(
    (await stale.$context).internalAdapter.createSession(attempt.subject),
  ).rejects.toThrow();
  expect((await state(id))?.failed_login_attempts).toBe(0);
  for (const cookie of [a, b])
    await error(await session(cookie), 401, "UNAUTHENTICATED");
  expect((await login(email)).status).toBe(401);
  await cookieFor(email, "123456");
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

test("logout never confirms a failed revocation and hostile mutations cannot change a profile", async () => {
  const { email } = await create("logout");
  const cookie = await cookieFor(email);
  await error(
    await request(
      me,
      "PATCH",
      { name: "Changed" },
      cookie,
      undefined,
      "https://evil.example.com",
    ),
    403,
    "CSRF_INVALID",
  );
  await error(
    await request("/api/auth/sign-out", "POST", {}, cookie, undefined, ""),
    403,
    "CSRF_INVALID",
  );
  await db
    .prepare(
      "CREATE TRIGGER fail_logout BEFORE DELETE ON auth_sessions BEGIN SELECT RAISE(ABORT, 'unavailable'); END",
    )
    .run();
  try {
    const res = await request("/api/auth/sign-out", "POST", {}, cookie);
    await error(res, 503, "SERVICE_UNAVAILABLE");
    expect(res.headers.has("set-cookie")).toBe(false);
    expect((await info(cookie)).user.name).toBe("Alex");
  } finally {
    await db.prepare("DROP TRIGGER fail_logout").run();
  }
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
