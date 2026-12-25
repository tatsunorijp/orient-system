import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { createApp } from "../apps/api/src/app.ts";
import worker from "../apps/api/src/index.ts";
import type { Bindings } from "../apps/api/src/env.ts";
import { createSignIn } from "../apps/api/src/modules/access/application/access.ts";
import { capture } from "../apps/api/src/modules/access/infrastructure/login.ts";
import * as auth from "../apps/api/src/modules/access/infrastructure/auth.ts";
import {
  sessionResponse,
  signInResponse,
} from "../packages/contracts/access.ts";
import {
  api,
  cookieFor,
  create,
  current,
  db,
  env,
  generic,
  info,
  me,
  origin,
  password,
  signIn,
  state,
  target,
} from "./harness.ts";

// The actual Hono app runs in the instrumented process against the isolated
// D1 binding. Only the selected operation fails. No test route ships.
const app = createApp();
const failureText = "private-provider-error";
const secretHeader = "Bearer private-header";
beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "info").mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

function send(
  path: string,
  method: string,
  body?: unknown,
  cookie = "",
  bindings = env,
) {
  return app.request(
    api + path,
    {
      method,
      headers: {
        origin,
        "Content-Type": "application/json",
        cookie,
        authorization: secretHeader,
        "CF-Connecting-IP": crypto.randomUUID(),
      },
      body: JSON.stringify(body),
    },
    bindings,
  );
}
const login = (email: string, cookie = "", bindings = env) =>
  send(signIn, "POST", { email, password }, cookie, bindings);

function failingBinding(pattern: RegExp, onDelete?: () => void): Bindings {
  const DB = new Proxy(db, {
    get(target, key) {
      if (key !== "prepare") return Reflect.get(target, key);
      return (sql: string) => {
        if (/delete from/i.test(sql)) onDelete?.();
        if (pattern.test(sql)) throw new Error(failureText);
        return target.prepare(sql);
      };
    },
  });
  return { ...env, DB };
}

async function unavailable(
  response: Response,
  failure: string,
  compensation?: string,
) {
  const requestId = response.headers.get("x-request-id");
  expect(response.status).toBe(503);
  expect(response.headers.has("set-cookie")).toBe(false);
  expect(await response.json()).toEqual({
    error: {
      code: "SERVICE_UNAVAILABLE",
      message: "Service unavailable.",
      requestId,
    },
  });
  expect(console.error).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({
      instance: env.INSTANCE,
      requestId,
      status: 503,
      failure,
      compensation,
    }),
  );
}

async function sessionIds() {
  const rows = await db
    .prepare("SELECT id FROM auth_sessions ORDER BY id")
    .all<{ id: string }>();
  return rows.results.map(({ id }) => id);
}

test("a failed post-issuance join discards exactly the new token and preserves both prior identities", async () => {
  const original = await create("original");
  const account = await create("another");
  const incoming = await cookieFor(original.email);
  const device = await cookieFor(account.email);
  const before = await sessionIds();
  const response = await login(
    account.email,
    incoming,
    failingBinding(/from "auth_sessions" inner join/i),
  );
  await unavailable(response, "session_lookup");
  expect(await sessionIds()).toEqual(before);
  expect((await info(device)).user.id).toBe(account.id);
  expect((await info(incoming)).user.id).toBe(original.id);
  const logs = JSON.stringify([
    vi.mocked(console.error).mock.calls,
    vi.mocked(console.info).mock.calls,
  ]);
  for (const secret of [
    incoming,
    device,
    original.email,
    account.email,
    secretHeader,
    password,
    env.BETTER_AUTH_SECRET,
    failureText,
    "auth_sessions",
    "session_token",
    ...before,
  ])
    expect(logs).not.toContain(secret);
});

test.each([false, true])(
  "invalid persisted DTO with blocked deletion=%s preserves the root cause",
  async (blocked) => {
    const { email, id } = await create("invalid-dto-" + blocked);
    await db
      .prepare("UPDATE staff_users SET name='' WHERE id=?")
      .bind(id)
      .run();
    const before = await sessionIds();
    const bindings = blocked
      ? failingBinding(/delete from "auth_sessions"/i)
      : env;
    const response = await login(email, "", bindings);
    await unavailable(
      response,
      "contract_serialization",
      blocked ? "session_compensation" : undefined,
    );
    const remaining = await sessionIds();
    expect(remaining).toHaveLength(before.length + Number(blocked));
    expect(remaining).toEqual(expect.arrayContaining(before));
    // The insertion trigger committed. Rewinding this timestamp could clobber another login.
    expect((await state(id))?.last_login_at).toBeTypeOf("number");
    const logs = JSON.stringify(vi.mocked(console.error).mock.calls);
    expect(logs).not.toContain(failureText);
    if (blocked) {
      const token = await db
        .prepare(
          "SELECT token FROM auth_sessions WHERE user_id=(SELECT auth_subject FROM staff_users WHERE id=?)",
        )
        .bind(id)
        .first<string>("token");
      expect(token).toBeTruthy();
      expect(logs).not.toContain(token);
    }
  },
);

test("a provider failure before confirmation does not discard any session", async () => {
  const { email } = await create("provider");
  const cookie = await cookieFor(email);
  const before = await sessionIds();
  const discard = vi.fn();
  const binding = failingBinding(/insert into "auth_sessions"/i, discard);
  await unavailable(await login(email, cookie, binding), "auth_provider");
  expect(discard).not.toHaveBeenCalled();
  expect(await sessionIds()).toEqual(before);
  expect((await info(cookie)).user.email).toBe(email);
});

async function confirmed(label: string) {
  const { email } = await create(label);
  const issued = await auth.issue(
    env,
    { email, password },
    await capture(db, email),
  );
  if (!issued) throw new Error("Expected issuance");
  const { actor } = await issued.load();
  if (!actor) throw new Error("Expected actor");
  return { email, issued, actor };
}

test("a rejected cookie append cannot leak an earlier header to the 503", async () => {
  const { email, issued, actor } = await confirmed("cookie-append");
  const discard = vi.fn(issued.discard);
  vi.spyOn(auth, "issue").mockResolvedValueOnce({
    load: async () => ({
      actor,
      cookies: ["first=private", "bad=header\ninvalid"],
    }),
    discard,
  });
  await unavailable(await login(email), "contract_serialization");
  expect(discard).toHaveBeenCalledOnce();
});

test("a missing provider cookie after confirmation is an issuance fault", async () => {
  const { email, issued } = await confirmed("missing-cookie");
  vi.spyOn(auth, "issue").mockResolvedValueOnce(issued);
  const cookies = vi
    .spyOn(Headers.prototype, "getSetCookie")
    .mockReturnValue([]);
  const response = await login(email);
  cookies.mockRestore();
  await unavailable(response, "session_issuance");
  expect((await issued.load()).actor).toBeNull();
});

test.each(["revoked", "inactive", "expired"])(
  "a %s issuance remains a generic denial even if cleanup fails",
  async (reason) => {
    const { email, issued, actor } = await confirmed("denial-" + reason);
    const discard = vi.fn(async () => {
      throw new Error(failureText);
    });
    vi.spyOn(auth, "issue").mockResolvedValueOnce({
      load: async () => ({
        actor:
          reason === "revoked"
            ? null
            : {
                ...actor,
                expiresAt: reason === "expired" ? 0 : actor.expiresAt,
                user: { ...actor.user, isActive: reason !== "inactive" },
              },
        cookies: ["never=forward"],
      }),
      discard,
    });
    const response = await login(email);
    expect(response.status).toBe(401);
    expect(await response.json()).toEqual(generic);
    expect(response.headers.has("set-cookie")).toBe(false);
    expect(discard).toHaveBeenCalledOnce();
    expect(console.error).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        requestId: response.headers.get("x-request-id"),
        failure: generic.code,
        compensation: "session_compensation",
        status: 401,
      }),
    );
    await issued.discard();
  },
);

test("preserves the original asynchronous preparation failure and uses an injected clock", async () => {
  const { email, issued, actor } = await confirmed("clock");
  const prepare = vi.fn(async () => {
    throw new Error("serialization");
  });
  const notify = vi.fn();
  const port = { capture: async () => undefined, issue: async () => issued };
  await expect(
    createSignIn(port, () => actor.expiresAt - 1)(
      { email, password },
      "request",
      prepare,
      notify,
    ),
  ).rejects.toThrow("serialization");
  expect(notify).not.toHaveBeenCalled();
  expect((await issued.load()).actor).toBeNull();
});

test("configuration errors are classified before credentials reach the database", async () => {
  await unavailable(
    await login("user@example.com", "", {
      ...env,
      BETTER_AUTH_SECRET: "short",
    }),
    "configuration",
  );
});

test("rate limit storage errors fail closed and do not reach the provider", async () => {
  const provider = vi.spyOn(auth, "issue");
  await unavailable(
    await login("user@example.com", "", failingBinding(/login_limits/)),
    "database",
  );
  expect(provider).not.toHaveBeenCalled();
});

test("unknown exceptions are correlated without logging raw request or error data", async () => {
  const isolated = createApp();
  isolated.get("/test/:id", () => {
    throw new Error(failureText);
  });
  await unavailable(
    await isolated.request(api + "/test/private-value", {}, env),
    "unexpected",
  );
  const logs = JSON.stringify(vi.mocked(console.error).mock.calls);
  expect(logs).toContain("/test/:id");
  expect(logs).not.toContain("private-value");
  expect(logs).not.toContain(failureText);
});

test("session reads, guarded edits and revocation share one identity without exposing credentials", async () => {
  const { email, id } = await create("guarded", "admin");
  const user = await create("editable");
  const response = await login(email);
  const body = signInResponse.parse(await response.json());
  const cookie = response.headers.get("set-cookie")!.split(";")[0];
  const read = await send(current, "GET", undefined, cookie);
  expect(sessionResponse.parse(await read.json()).data).toEqual(body.data);
  expect(body.data.user.id).toBe(id);
  const edit = await send(me, "PATCH", { name: "Edited" }, cookie);
  expect(await edit.json()).toMatchObject({ data: { id, name: "Edited" } });
  expect(
    (await send(target(user.id), "PATCH", { isActive: false }, cookie)).status,
  ).toBe(200);
  expect(
    (
      await send(
        target(user.id),
        "PATCH",
        { isActive: true, role: "admin" },
        cookie,
      )
    ).status,
  ).toBe(200);
  const out = await send("/api/auth/sign-out", "POST", undefined, cookie);
  expect(out.status).toBe(200);
  expect(out.headers.get("set-cookie")).toMatch(/Max-Age=0/);
  expect((await send(current, "GET", undefined, cookie)).status).toBe(401);
  expect(JSON.stringify(vi.mocked(console.info).mock.calls)).not.toContain(
    cookie,
  );
});

test("revocation failures preserve the usable cookie for a retry", async () => {
  const { email } = await create("revocation");
  const cookie = await cookieFor(email);
  const result = await send(
    "/api/auth/sign-out",
    "POST",
    undefined,
    cookie,
    failingBinding(/delete from "auth_sessions"/i),
  );
  await unavailable(result, "session_revocation");
  expect((await info(cookie)).user.email).toBe(email);
});

test("scheduled cleanup signals failure without relaying D1 details", async () => {
  await expect(
    worker.scheduled({} as ScheduledController, failingBinding(/login_limits/)),
  ).rejects.toThrow("Access cleanup failed");
  expect(console.error).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({
      failure: "database",
      requestId: expect.any(String),
      instance: env.INSTANCE,
    }),
  );
  expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toContain(
    failureText,
  );
});

test("an ignored deletion is visible as failed compensation", async () => {
  const { email, issued } = await confirmed("ignored-discard");
  await db
    .prepare(
      "CREATE TRIGGER ignore_discard BEFORE DELETE ON auth_sessions BEGIN SELECT RAISE(IGNORE); END",
    )
    .run();
  try {
    vi.spyOn(auth, "issue").mockResolvedValueOnce({
      load: async () => ({ actor: null, cookies: [] }),
      discard: issued.discard,
    });
    const response = await login(email);
    expect(response.status).toBe(401);
    expect(response.headers.has("set-cookie")).toBe(false);
    expect(console.error).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        failure: generic.code,
        compensation: "session_compensation",
      }),
    );
  } finally {
    await db.prepare("DROP TRIGGER ignore_discard").run();
    await issued.discard();
  }
});

test("a missing Origin on GET is valid but an explicitly empty one is rejected", async () => {
  const { email } = await create("read-origin");
  const cookie = await cookieFor(email);
  expect(
    (await app.request(api + current, { headers: { cookie } }, env)).status,
  ).toBe(200);
  const result = await app.request(
    api + current,
    { headers: { cookie, origin: "" } },
    env,
  );
  expect(result.status).toBe(403);
  expect(await result.json()).toMatchObject({
    error: { code: "CSRF_INVALID" },
  });
});
