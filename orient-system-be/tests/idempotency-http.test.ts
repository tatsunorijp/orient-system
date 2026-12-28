import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { sql } from "drizzle-orm";
import { createApp } from "../apps/api/src/app.ts";
import {
  createD1Write,
  writeContext,
  writeQuery,
  writeResponse,
} from "../apps/api/src/modules/idempotency/index.ts";
import { deleteQuery } from "../packages/contracts/catalog.ts";
import { api, origin, env, db, create, cookieFor, request } from "./harness.ts";
import { fixture, adapter, operation } from "./idempotency-fixture.ts";

beforeEach(() => {
  vi.spyOn(console, "info").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

const path = "/api/v1/admin/test-only";
test("DB-17/21/25 opt-in HTTP errors and 204 across independent verified sessions, no production route", async () => {
  const { email, id } = await create("replay", "admin");
  const cookie = await cookieFor(email),
    fresh = await cookieFor(email);
  const { input, context, state } = await fixture();
  const key = context.key;
  const app = createApp();
  const remove = createD1Write<{
    path: { id: string };
    query: { expectedVersion: number };
    body: null;
  }>(
    db,
    { method: "DELETE", name: "test.delete.v1", roles: ["admin"], status: 204 },
    async ({ path: { id }, query: { expectedVersion } }) => ({
      kind: "change",
      response: null,
      preconditions: [
        {
          reason: "VERSION_MISMATCH",
          condition: sql`EXISTS(SELECT 1 FROM products WHERE id=${id} AND version=${expectedVersion})`,
        },
      ],
      writes: [
        {
          statement: sql`DELETE FROM product_inventory WHERE product_id=${id}`,
          expectedChanges: 1,
        },
        {
          statement: sql`DELETE FROM products WHERE id=${id} AND version=${expectedVersion}`,
          expectedChanges: 1,
        },
      ],
      postconditions: [sql`NOT EXISTS(SELECT 1 FROM products WHERE id=${id})`],
      audit: { action: "test.delete", resourceId: id },
    }),
  );
  app.delete(path, async (c) =>
    writeResponse(
      c,
      await remove.execute(writeContext(c), {
        path: input.path,
        query: deleteQuery.parse(writeQuery(c)),
        body: null,
      }),
    ),
  );
  const send = (
    keys: string[],
    session = cookie,
    query = "expectedVersion=1",
  ) => {
    const headers = new Headers({ cookie: session, origin });
    for (const key of keys) headers.append("Idempotency-Key", key);
    return app.request(
      api + path + "?" + query,
      { method: "DELETE", headers },
      env,
    );
  };
  const failure = async (response: Response, status: number, code: string) => {
    expect(response.status).toBe(status);
    expect(await response.json()).toEqual({
      error: {
        code,
        message: expect.any(String),
        requestId: response.headers.get("X-Request-Id"),
      },
    });
    expect(response.headers.get("Cache-Control")).toBe("no-store");
  };
  await failure(await send([], ""), 401, "UNAUTHENTICATED");
  await failure(await send([]), 400, "IDEMPOTENCY_KEY_REQUIRED");
  await failure(await send([key, key]), 400, "INVALID_IDEMPOTENCY_KEY");
  await failure(
    await send([key], cookie, "expectedVersion=1&expectedVersion=1"),
    422,
    "VALIDATION_ERROR",
  );
  const original = await send([key.toUpperCase()]);
  const replay = await send([key], fresh);
  for (const response of [original, replay]) {
    expect(response.status).toBe(204);
    expect(await response.text()).toBe("");
    expect(response.headers.has("Set-Cookie")).toBe(false);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
  }
  expect(original.headers.get("X-Request-Id")).not.toBe(
    replay.headers.get("X-Request-Id"),
  );
  await failure(
    await send([key], fresh, "expectedVersion=2"),
    409,
    "IDEMPOTENCY_CONFLICT",
  );
  const saved = await state();
  expect(saved.product).toBeNull();
  expect(saved.records).toEqual([
    expect.objectContaining({
      actor_id: id,
      response_status: 204,
      response_body: null,
    }),
  ]);
  expect(saved.audits).toHaveLength(1);
  for (const route of [
    path,
    "/api/v1/admin/products",
    "/api/v1/admin/categories",
  ])
    expect((await request(route, "DELETE", undefined, cookie)).status).toBe(
      404,
    );
  const logs = JSON.stringify(vi.mocked(console.info).mock.calls);
  for (const privateValue of [
    cookie,
    fresh,
    key,
    email,
    saved.records[0].request_hash,
  ])
    expect(logs).not.toContain(privateValue);
});

test("JSON replay preserves bytes and per-request headers, corruption yields a safe 503", async () => {
  const { email } = await create("json-replay", "admin");
  const cookie = await cookieFor(email);
  const { input, context, state } = await fixture();
  const app = createApp();
  const write = adapter(undefined, {
    ...operation,
    status: 201,
    method: "POST",
    name: "test.adjust.v1",
  });
  app.post(path, async (c) =>
    writeResponse(c, await write.execute(writeContext(c), input)),
  );
  const send = () =>
    app.request(
      api + path,
      {
        method: "POST",
        headers: { origin, cookie, "Idempotency-Key": context.key },
      },
      env,
    );
  const first = await send(),
    second = await send();
  const { records } = await state();
  for (const result of [first, second]) {
    expect(result.status).toBe(201);
    expect(result.headers.get("Content-Type")).toContain("application/json");
    expect(result.headers.has("Set-Cookie")).toBe(false);
    expect(await result.text()).toBe(records[0].response_body);
  }
  expect(first.headers.get("X-Request-Id")).not.toBe(
    second.headers.get("X-Request-Id"),
  );
  await db
    .prepare("UPDATE idempotency_records SET response_body=? WHERE key=?")
    .bind('{"private":"corrupt snapshot"}', context.key)
    .run();
  const failure = await send();
  expect(failure.status).toBe(503);
  expect(await failure.json()).toMatchObject({
    error: { code: "SERVICE_UNAVAILABLE" },
  });
  const logs = JSON.stringify([
    vi.mocked(console.info).mock.calls,
    vi.mocked(console.error).mock.calls,
  ]);
  for (const privateValue of [
    context.key,
    cookie,
    email,
    records[0].request_hash,
    records[0].response_body,
    input.path.id,
    "corrupt snapshot",
  ])
    expect(logs).not.toContain(privateValue);
});
