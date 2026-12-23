import { expect, expectTypeOf, test, vi } from "vitest";
import { createApp } from "../apps/api/src/app.ts";
import type { ActorContext } from "../apps/api/src/modules/access/index.ts";
import { requireActor } from "../apps/api/src/shared/http.ts";
import {
  api,
  env,
  origin,
  password,
  signIn,
  me,
  request,
  server,
  db,
  error,
  create,
  state,
} from "./harness.ts";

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
    expect(res.headers.has("access-control-expose-headers")).toBe(false);
    await error(res, 403, "CSRF_INVALID");
  }
  const preflight = await request(me, "OPTIONS");
  expect(preflight.status).toBe(204);
  expect(preflight.headers.get("access-control-allow-methods")).toBe(
    "GET,POST,PATCH",
  );
  expect(preflight.headers.get("access-control-allow-headers")).toBe(
    "Content-Type",
  );
  expect(preflight.headers.get("access-control-allow-origin")).toBe(origin);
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
  // Keep the bucket in the requested window if this test spans a UTC minute.
  await db
    .prepare(
      `CREATE TRIGGER fixed_window BEFORE INSERT ON login_limits
    WHEN NEW.source='198.51.100.7' BEGIN
      UPDATE login_limits SET window=NEW.window WHERE source=NEW.source;
    END`,
    )
    .run();
  try {
    for (let i = 0; i < 20; i++)
      await error(
        await request(signIn, "POST", "{", "", ip),
        400,
        "INVALID_JSON",
      );
    const limited = await request(
      signIn,
      "POST",
      { email, password: "wrong" },
      "",
      ip,
    );
    expect(limited.headers.get("access-control-allow-origin")).toBe(origin);
    expect(limited.headers.get("access-control-allow-credentials")).toBe(
      "true",
    );
    expect(
      limited.headers.get("access-control-expose-headers")?.split(/,\s*/),
    ).toEqual(["X-Request-Id", "Retry-After"]);
    expect(limited.headers.get("retry-after")).toMatch(
      /^(?:[1-9]|[1-5]\d|60)$/,
    );
    await error(limited, 429, "RATE_LIMITED");
    expect((await state(id))?.failed_login_attempts).toBe(0);
  } finally {
    await db.prepare("DROP TRIGGER fixed_window").run();
  }
});

test("rejects oversized and non-JSON requests and logs configuration failures safely", async () => {
  await error(
    await request(signIn, "POST", "x".repeat(8193)),
    413,
    "FILE_TOO_LARGE",
  );
  await error(
    await request(signIn, "POST", "x".repeat(8192)),
    400,
    "INVALID_JSON",
  );
  const unsupported = await server
    .getWorker()
    .fetch(api + signIn, { method: "POST", headers: { origin }, body: "{}" });
  await error(unsupported, 415, "UNSUPPORTED_MEDIA_TYPE");
  const result = await server
    .getWorker()
    .fetch("https://untrusted.example.com" + signIn + "?secret=private-value", {
      method: "POST",
      headers: { origin },
    });
  await error(result, 503, "SERVICE_UNAVAILABLE");
  const logs = JSON.stringify(server.getLogs());
  expect(logs).toContain(result.headers.get("x-request-id"));
  expect(logs).toContain("SERVICE_UNAVAILABLE");
  expect(logs).not.toContain("private-value");
});

test("stale session insertion is indistinguishable from invalid credentials over HTTP", async () => {
  const { email, id } = await create("stale");
  await db
    .prepare(
      "CREATE TRIGGER simulate_stale BEFORE INSERT ON auth_sessions BEGIN SELECT RAISE(ABORT, 'STALE_LOGIN'); END",
    )
    .run();
  try {
    const stale = await request(signIn, "POST", { email, password });
    const unknown = await request(signIn, "POST", {
      email: "unknown@example.com",
      password,
    });
    expect(stale.status).toBe(401);
    expect(await stale.json()).toEqual(await unknown.json());
    expect(stale.headers.has("set-cookie")).toBe(false);
    expect((await state(id))?.last_login_at).toBeNull();
  } finally {
    await db.prepare("DROP TRIGGER simulate_stale").run();
  }
});

test("independent routes inherit request metadata without Manager policy", async () => {
  const app = createApp();
  app.put("/test-only", (c) => c.text("ok"));
  const log = vi.spyOn(console, "info").mockImplementation(() => {});
  try {
    const res = await app.request(
      api + "/test-only",
      { method: "PUT", body: "x".repeat(8193) },
      env,
    );
    expect(res.status).toBe(200);
    expect(res.headers.has("x-request-id")).toBe(true);
    expect(res.headers.has("cache-control")).toBe(false);
    expect(res.headers.has("access-control-allow-origin")).toBe(false);
    expect(log).toHaveBeenCalledWith(
      expect.objectContaining({ action: "/test-only", status: 200 }),
    );
  } finally {
    log.mockRestore();
  }
});

test("an actor-dependent route fails closed if the session guard is missing", async () => {
  const app = createApp();
  const operation = vi.fn();
  app.get("/test-actor", (c) => {
    expectTypeOf(c.get("actor")).toEqualTypeOf<ActorContext | undefined>();
    operation(requireActor(c));
    return c.text("ok");
  });
  const log = vi.spyOn(console, "info").mockImplementation(() => {});
  try {
    const response = await app.request(api + "/test-actor", {}, env);
    expect(response.status).toBe(401);
    expect(await response.json()).toMatchObject({
      error: { code: "UNAUTHENTICATED" },
    });
    expect(operation).not.toHaveBeenCalled();
  } finally {
    log.mockRestore();
  }
});
