import { expect, test } from "vitest";
import { cleanup } from "../apps/api/src/modules/access/infrastructure/login.ts";

import { signInResponse, userDTO } from "../packages/contracts/access.ts";
import {
  db,
  me,
  password,
  signIn,
  request,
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

test("sign-in returns the new session even when another user's cookie is present", async () => {
  const previous = await create("previous", "admin");
  const oldCookie = await cookieFor(previous.email);
  const { id, email } = await create("next", "user");
  const response = await request(
    signIn,
    "POST",
    { email, password },
    oldCookie,
  );
  expect(response.status).toBe(200);
  const { data } = signInResponse.parse(await response.json());
  expect(data.user).toMatchObject({ id, email, role: "user", isActive: true });
  expect(data.user.lastLoginAt).toBe(
    new Date(Number((await state(id))?.last_login_at)).toISOString(),
  );
  expect(Date.parse(data.expiresAt) - Date.parse(data.user.lastLoginAt!)).toBe(
    604800000,
  );
  const cookie = response.headers.get("set-cookie")!.split(";")[0];
  expect(await info(cookie)).toEqual(data);
  expect((await info(oldCookie)).user.id).toBe(previous.id);
});

test("revocation before the sign-in response withholds the cookie and profile", async () => {
  const { email } = await create("revoked");
  await db
    .prepare(
      "CREATE TRIGGER revoke_on_insert AFTER INSERT ON auth_sessions BEGIN DELETE FROM auth_sessions WHERE id=NEW.id; END",
    )
    .run();
  try {
    const response = await login(email);
    expect(response.status).toBe(401);
    expect(await json(response)).toEqual(generic);
    expect(response.headers.has("set-cookie")).toBe(false);
  } finally {
    await db.prepare("DROP TRIGGER revoke_on_insert").run();
  }
});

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
