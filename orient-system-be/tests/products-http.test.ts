import { expect, test } from "vitest";
import type { Bindings } from "../apps/api/src/env.ts";
import { api, origin, server, migrate } from "./harness.ts";
import {
  admin,
  staff,
  seed,
  send,
  failure,
  state,
  uuid,
  query,
  beforeBatch,
} from "./categories-fixture.ts";
import {
  both,
  collection,
  create,
  deletion,
  edit,
  item,
  list,
  read,
} from "./products-fixture.ts";

test("PROD-01/02 verified roles, origin, key checks and installation isolation", async () => {
  const owner = await staff("owner"),
    user = await staff("user");
  const product = await create(both, owner);
  const { id } = product;
  for (const account of [user, admin, owner]) {
    expect(await read(await send("GET", item(id), undefined, account))).toEqual(
      product,
    );
    expect((await list({}, account)).data).toEqual([product]);
  }
  const before = await state();
  for (const [method, path, body] of [
    ["POST", collection, both],
    ["PATCH", item(id), { expectedVersion: 1, name: "New" }],
    ["DELETE", deletion(id), undefined],
  ] as const) {
    await failure(await send(method, path, body, user), 403, "FORBIDDEN");
    await failure(
      await send(method, path, body, { cookie: "" }),
      401,
      "UNAUTHENTICATED",
    );
    await failure(
      await send(method, path, body, { from: origin + ".invalid" }),
      403,
      "CSRF_INVALID",
    );
    for (const key of [null, "", "invalid", uuid() + ", " + uuid()])
      await failure(
        await send(method, path, body, { key }),
        400,
        key === null ? "IDEMPOTENCY_KEY_REQUIRED" : "INVALID_IDEMPOTENCY_KEY",
      );
  }
  expect(await state()).toEqual(before);
  expect((await edit(id, 1, { name: "New" }, owner)).version).toBe(2);
  expect((await send("DELETE", deletion(id, 2), undefined, owner)).status).toBe(
    204,
  );
  const other = server.getWorker<Bindings>("other");
  const { DB } = await other.getEnv();
  await migrate(DB);
  const cross = await other.fetch("https://other.example.com" + collection, {
    method: "POST",
    headers: {
      origin,
      cookie: owner.cookie,
      "Content-Type": "application/json",
      "Idempotency-Key": String(before.records[0].key),
    },
    body: JSON.stringify(both),
  });
  expect(cross.status).toBe(401);
  expect(await DB.prepare("SELECT * FROM products").raw()).toEqual([]);
  expect(await DB.prepare("SELECT * FROM idempotency_records").raw()).toEqual(
    [],
  );
});

test.each(["demote", "expire", "revoke", "lock"] as const)(
  "PROD-01 %s after planning denies commit, direct mutation and historical replay",
  async (mode) => {
    const { id, cookie } = admin;
    const key = uuid();
    const product = await create(both, { key });
    const before = await state();
    const changes = {
      demote: "UPDATE staff_users SET role='user' WHERE id=?",
      expire:
        "UPDATE auth_sessions SET created_at=1,expires_at=604800001 WHERE user_id=(SELECT auth_subject FROM staff_users WHERE id=?)",
      revoke:
        "DELETE FROM auth_sessions WHERE user_id=(SELECT auth_subject FROM staff_users WHERE id=?)",
      lock: "UPDATE staff_users SET is_active=0,locked_at=1,failed_login_attempts=10 WHERE id=?",
    };
    const database = beforeBatch(() => query(changes[mode], id).run());
    const status = mode === "demote" ? 403 : 401;
    const code =
      mode === "demote"
        ? "FORBIDDEN"
        : mode === "expire"
          ? "SESSION_EXPIRED"
          : "UNAUTHENTICATED";
    await failure(
      await send(
        "PATCH",
        item(product.id),
        { expectedVersion: 1, name: "Other" },
        { cookie, database },
      ),
      status,
      code,
    );
    await failure(
      await send("DELETE", deletion(product.id), undefined, { cookie }),
      status,
      code,
    );
    await failure(
      await send("POST", collection, both, { key, cookie }),
      status,
      code,
    );
    expect(await state()).toEqual(before);
  },
);

test("PROD-02 keyed preflight is scoped to the exact method and resource", async () => {
  const path = item(uuid());
  for (const [url, method, allowed] of [
    [collection, "POST", true],
    [path, "PATCH", true],
    [path + "?expectedVersion=1", "DELETE", true],
    [path, "GET", false],
    [collection, "GET", false],
    [collection, "DELETE", false],
    [path, "POST", false],
    [path, "PUT", false],
    [item("bad"), "PATCH", false],
    [path + "/image", "DELETE", false],
  ] as const) {
    const res = await server.getWorker().fetch(api + url, {
      method: "OPTIONS",
      headers: {
        origin,
        "Access-Control-Request-Method": method,
        "Access-Control-Request-Headers": "content-type,idempotency-key",
      },
    });
    expect(res.status).toBe(204);
    expect(res.headers.get("Access-Control-Allow-Credentials")).toBe("true");
    expect(res.headers.get("Access-Control-Allow-Origin")).toBe(origin);
    expect(res.headers.get("Access-Control-Allow-Headers")).toBe(
      allowed ? "Content-Type,Idempotency-Key" : "Content-Type",
    );
    if (allowed)
      expect(res.headers.get("Access-Control-Allow-Methods")).toBe(method);
  }
  for (const [method, url] of [
    ["PUT", path],
    ["POST", path],
    ["DELETE", collection],
    ["GET", path + "/image"],
    ["GET", "/api/v1/public/products"],
    ["GET", "/api/v1/admin/menu/other"],
  ])
    await failure(await send(method, url), 404, "NOT_FOUND");
});

test("PROD-02/03 strict paths, filters, JSON types, duplicate decoded keys and transport boundaries", async () => {
  const { id } = await create();
  const before = await state();
  for (const q of [
    "q=",
    "q=%CC%81",
    "q=+",
    "q=%0Afoo%0Abar",
    "q=" + "a".repeat(101),
    "q=x&%71=y",
    "q=" + encodeURIComponent("🍣".repeat(51)),
    "categoryId=",
    "categoryId=other",
    "categoryId=" + id + "&categoryId=" + id,
    "status=MENU",
    "status=menu&status=menu",
    "unknown=1",
    "limit=20",
    "limit=10&limit=25",
    "offset=-1",
    "offset=01",
    "offset=1.1",
    "offset=9007199254740992",
  ])
    await failure(
      await send("GET", collection + "?" + q),
      422,
      "VALIDATION_ERROR",
    );
  for (const [method, path, body] of [
    ["GET", item("bad")],
    ["GET", item(id) + "?q=a"],
    ["POST", collection + "?q=a", both],
    ["PATCH", item(id) + "?q=a", { expectedVersion: 1, name: "New" }],
    ["DELETE", item(id)],
    ["DELETE", deletion(id) + "&expectedVersion=1"],
    ["DELETE", deletion(id), " "],
    ["POST", collection, '{"name":"a","n\\u0061me":"b"}'],
    [
      "POST",
      collection,
      '{"name":"a","menu":{"isEnabled":true,"is\\u0045nabled":false}}',
    ],
    [
      "POST",
      collection,
      '{"name":"a","inventory":{"unit":"kg","unit":"g","isEnabled":false,"stockQuantity":0}}',
    ],
    [
      "PATCH",
      item(id),
      '{"expectedVersion":1,"menu":{"isAvailable":true,"isAvailable":false}}',
    ],
    [
      "PATCH",
      item(id),
      '{"expectedVersion":1,"inventory":{"stockQuantity":1,"stock\\u0051uantity":2}}',
    ],
    ["PATCH", item(id), '{"expectedVersion":2,"expectedVersion":1,"name":"a"}'],
  ] as const)
    await failure(await send(method, path, body), 422, "VALIDATION_ERROR");
  for (const fields of [
    {},
    { menu: {} },
    { inventory: {} },
    { menu: { isAvailable: "true" } },
    { inventory: { isEnabled: 0 } },
    { menu: { other: true } },
    { id },
    { version: 1 },
    { categoryName: "A" },
    { stockStatus: "low_stock" },
    { sortOrder: 100 },
    { deletedAt: null },
    { imageUrl: null },
    { subtitle: "a\nb" },
    { name: "🍣".repeat(51) },
    { name: "\u0301" },
  ])
    await failure(
      await send("PATCH", item(id), { expectedVersion: 1, ...fields }),
      422,
      "VALIDATION_ERROR",
    );
  for (const [method, path] of [
    ["POST", collection],
    ["PATCH", item(id)],
  ]) {
    await failure(await send(method, path, "{"), 400, "INVALID_JSON");
    await failure(
      await send(method, path, both, { type: "text/plain" }),
      415,
      "UNSUPPORTED_MEDIA_TYPE",
    );
  }
  for (const [method, path] of [
    ["POST", collection],
    ["PATCH", item(id)],
    ["DELETE", deletion(id)],
  ])
    await failure(
      await send(method, path, "x".repeat(8193)),
      413,
      "FILE_TOO_LARGE",
    );
  expect(await state()).toEqual(before);
  const body = {
    ...both,
    name: "茶".repeat(100),
    subtitle: "菜".repeat(150),
    description: '}{ "isEnabled": \\" {' + "米".repeat(970),
    categoryId: await seed(),
    imageKey: null,
  };
  const text = JSON.stringify(body);
  const bytes = new TextEncoder().encode(text).length;
  expect(bytes).toBeLessThan(8192);
  const saved = await read(
    await send("POST", collection, text + " ".repeat(8192 - bytes)),
    201,
  );
  expect(saved).toMatchObject(body);
  expect((await list({ q: body.name })).data).toEqual([saved]);
});
