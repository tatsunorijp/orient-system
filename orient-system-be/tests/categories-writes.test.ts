import { expect, onTestFinished, test, vi } from "vitest";
import { categoryResponse } from "../packages/contracts/catalog.ts";
import { db, cookieFor } from "./harness.ts";
import {
  admin,
  beforeBatch,
  collection,
  deletion,
  failure,
  item,
  order,
  products,
  query,
  read,
  seed,
  send,
  staff,
  state,
  uuid,
  withFault,
} from "./categories-fixture.ts";

test("CAT-15/18/19/22 append, merge, no-op, conflict, delete and reuse an active name", async () => {
  const original = (await order())!;
  const first = await read(
    await send("POST", collection, { name: "  Café ", description: " Day " }),
    201,
  );
  expect(first).toMatchObject({
    name: "Café",
    description: "Day",
    sortOrder: 100,
    productCount: 0,
    version: 1,
    createdAt: first.lastUpdatedAt,
  });
  expect(
    await query(
      "SELECT normalized_name FROM categories WHERE id=?",
      first.id,
    ).first("normalized_name"),
  ).toBe("cafe");
  await failure(
    await send("POST", collection, { name: "cafe" }),
    409,
    "CATEGORY_NAME_CONFLICT",
  );
  const second = await read(
    await send("POST", collection, { name: "Tea" }),
    201,
  );
  expect(second).toMatchObject({ description: null, sortOrder: 200 });
  const revision = await order();
  expect(revision?.order_version).toBe(original.order_version + 2);
  const path = item(first.id);
  const update = (expectedVersion: number, fields: object) =>
    send("PATCH", path, { expectedVersion, ...fields });
  const renamed = await read(await update(1, { name: "Cafe" }));
  expect(renamed).toEqual({
    ...first,
    name: "Cafe",
    version: 2,
    lastUpdatedAt: renamed.lastUpdatedAt,
  });
  await failure(
    await update(2, { name: "Téa" }),
    409,
    "CATEGORY_NAME_CONFLICT",
  );
  const cleared = await read(await update(2, { description: null }));
  expect(cleared).toEqual({
    ...renamed,
    version: 3,
    description: null,
    lastUpdatedAt: cleared.lastUpdatedAt,
  });
  expect(
    await read(await update(3, { name: " Cafe ", description: " " })),
  ).toEqual(cleared);
  await failure(await update(2, { name: "Cafe" }), 409, "VERSION_CONFLICT");
  await failure(
    await send("DELETE", deletion(first.id, 2)),
    409,
    "VERSION_CONFLICT",
  );
  expect(await order()).toEqual(revision);
  expect((await send("DELETE", deletion(first.id, 3))).status).toBe(204);
  const deleted = await query(
    "SELECT * FROM categories WHERE id=?",
    first.id,
  ).first();
  expect(deleted).toMatchObject({
    version: 4,
    deleted_at: deleted!.last_updated_at,
  });
  expect((await order())?.order_version).toBe(original.order_version + 3);
  await failure(await update(4, { description: "again" }), 404, "NOT_FOUND");
  await failure(await send("DELETE", deletion(first.id, 4)), 404, "NOT_FOUND");
  expect(
    await query(
      "SELECT action,actor_user_id FROM audit_logs WHERE resource_id=? ORDER BY rowid",
      first.id,
    ).raw(),
  ).toEqual(
    ["created", "updated", "updated", "deleted"].map((action) => [
      "category." + action,
      admin.id,
    ]),
  );
  expect((await state()).records).toHaveLength(6);
  const reused = await read(
    await send("POST", collection, { name: "CAFÉ" }),
    201,
  );
  expect(reused.id).not.toBe(first.id);
  expect(reused.sortOrder).toBe(300);
});

test("CAT-23 unlink exactly active products, rank only enabled menu members and preserve history", async () => {
  const id = await seed();
  const [a, b, c, d, e, historical] = await products(id, 6);
  const [tail, disabled] = await products(null, 2);
  await products(await seed(), 1);
  const photo = uuid();
  await db.batch([
    query("UPDATE products SET sort_order=10 WHERE id IN (?,?)", b, c),
    query("UPDATE products SET sort_order=800 WHERE id=?", tail),
    query("UPDATE products SET sort_order=9000 WHERE id=?", disabled),
    query(
      "UPDATE products SET deleted_at=200,last_updated_at=200,version=2 WHERE id=?",
      historical,
    ),
    query(
      "INSERT INTO product_menu VALUES (?,1,0),(?,1,1),(?,0,1),(?,1,1),(?,1,0),(?,0,1)",
      a,
      b,
      d,
      historical,
      tail,
      disabled,
    ),
    query(
      "INSERT INTO product_inventory VALUES (?,1,'kg',0,NULL),(?,1,'unit',1000,0)",
      b,
      c,
    ),
    query(
      "INSERT INTO media_assets VALUES (?,'image/jpeg',42,?,100)",
      photo,
      admin.id,
    ),
    query(
      "UPDATE products SET image_key=?,image_url='https://example.com/photo' WHERE id=?",
      photo,
      e,
    ),
  ]);
  expect((await read(await send("GET", item(id)))).productCount).toBe(5);
  const before = await state();
  const key = uuid();
  const response = await send("DELETE", deletion(id), undefined, { key });
  expect(response.status).toBe(204);
  const after = await state();
  const time = after.categories[0].deleted_at;
  expect(after.categories).toEqual([
    {
      ...before.categories[0],
      deleted_at: time,
      last_updated_at: time,
      version: 2,
    },
    before.categories[1],
  ]);
  const moved = [a, b].sort();
  expect(after.products).toEqual(
    before.products.map((p) => {
      if (p.category_id !== id || p.deleted_at !== null) return p;
      const rank = moved.indexOf(String(p.id));
      return {
        ...p,
        category_id: null,
        version: 2,
        last_updated_at: time,
        sort_order: rank < 0 ? p.sort_order : 900 + rank * 100,
      };
    }),
  );
  expect(after.menu).toEqual(before.menu);
  expect(after.inventory).toEqual(before.inventory);
  expect(after.revision).toEqual({
    id: 1,
    order_version: Number(before.revision.order_version) + 1,
    last_updated_at: time,
  });
  expect(after.audits).toEqual([
    expect.objectContaining({
      actor_user_id: admin.id,
      action: "category.deleted",
      resource_id: id,
      request_id: response.headers.get("X-Request-Id"),
    }),
  ]);
  expect(after.records).toEqual([
    expect.objectContaining({ key, response_status: 204, response_body: null }),
  ]);
  expect(after.assertions).toEqual([]);
});

test.each(["same key", "same name", "distinct names"])(
  "CAT-16/17 contested create with %s",
  async (mode) => {
    const initial = (await order())!;
    const key = uuid();
    const name = "Café";
    let winner!: Response;
    const database = beforeBatch(async () => {
      winner = await send("POST", collection, { name }, { key });
    });
    const competing = await send(
      "POST",
      collection,
      {
        name:
          mode === "same key" ? name : mode === "same name" ? "CAFE" : "Tea",
      },
      { key: mode === "same key" ? key : uuid(), database },
    );
    expect(winner.status).toBe(201);
    if (mode === "same key") {
      expect(competing.status).toBe(201);
      expect(await competing.text()).toBe(await winner.text());
    } else {
      await failure(
        competing,
        409,
        mode === "same name" ? "CATEGORY_NAME_CONFLICT" : "CATALOG_CONFLICT",
      );
    }
    const rows = await state();
    expect(rows.categories).toHaveLength(1);
    expect(rows.categories[0]).toMatchObject({ name, sort_order: 100 });
    expect(rows.revision.order_version).toBe(initial.order_version + 1);
    expect(rows.audits).toHaveLength(1);
    expect(rows.records).toHaveLength(1);
  },
);

test.each(["edit", "name", "create tail", "revision", "count", "noop count"])(
  "CAT-17/20/21 detects %s drift after planning",
  async (mode) => {
    const id = await seed("Tea");
    let changed!: Awaited<ReturnType<typeof state>>;
    const database = beforeBatch(async () => {
      if (mode === "edit")
        await query("UPDATE categories SET version=2 WHERE id=?", id).run();
      else if (mode === "name") await seed("CAFÉ");
      else if (mode === "create tail") await seed("New", 500);
      else if (mode === "revision")
        await query("UPDATE menu_order SET order_version=2").run();
      else await products(id, 1);
      changed = await state();
    });
    const result =
      mode === "create tail" || mode === "revision"
        ? await send("POST", collection, { name: "Cafe" }, { database })
        : await send(
            "PATCH",
            item(id),
            {
              name: mode === "noop count" ? "Tea" : "Cafe",
              expectedVersion: 1,
            },
            { database },
          );
    await failure(
      result,
      409,
      mode === "name"
        ? "CATEGORY_NAME_CONFLICT"
        : mode === "edit"
          ? "VERSION_CONFLICT"
          : "CATALOG_CONFLICT",
    );
    expect(await state()).toEqual(changed);
  },
);

test.each([
  "join",
  "leave",
  "swap",
  "version",
  "position",
  "time",
  "enabled",
  "availability",
  "tail",
  "tail identity",
  "category",
] as const)(
  "CAT-24 deletion rejects %s drift at dispatch without changing any contested state",
  async (mode) => {
    const id = await seed();
    const [member] = await products(id, 3);
    const [outside, tail] = await products(null, 2);
    await query(
      "INSERT INTO product_menu VALUES (?,1,1),(?,1,0)",
      member,
      tail,
    ).run();
    const changes = {
      join: query("UPDATE products SET category_id=? WHERE id=?", id, outside),
      leave: query("UPDATE products SET category_id=NULL WHERE id=?", member),
      swap: query(
        "UPDATE products SET category_id=CASE WHEN id=? THEN NULL ELSE ? END WHERE id IN (?,?)",
        member,
        id,
        member,
        outside,
      ),
      version: query(
        "UPDATE products SET version=version+1 WHERE id=?",
        member,
      ),
      position: query("UPDATE products SET sort_order=77 WHERE id=?", member),
      time: query(
        "UPDATE products SET version=2,last_updated_at=101 WHERE id=?",
        member,
      ),
      enabled: query(
        "UPDATE product_menu SET is_enabled=0 WHERE product_id=?",
        member,
      ),
      availability: query(
        "UPDATE product_menu SET is_available=0 WHERE product_id=?",
        member,
      ),
      tail: query("UPDATE products SET sort_order=21 WHERE id=?", tail),
      "tail identity": query(
        "UPDATE product_menu SET product_id=? WHERE product_id=?",
        outside,
        tail,
      ),
      category: query(
        "UPDATE categories SET deleted_at=100,version=2 WHERE id=?",
        id,
      ),
    };
    if (mode === "tail identity")
      await query(
        "UPDATE products SET sort_order=20 WHERE id=?",
        outside,
      ).run();
    let changed!: Awaited<ReturnType<typeof state>>;
    const database = beforeBatch(async () => {
      await changes[mode].run();
      changed = await state();
    });
    await failure(
      await send("DELETE", deletion(id), undefined, { database }),
      409,
      mode === "category" ? "VERSION_CONFLICT" : "CATALOG_CONFLICT",
    );
    expect(await state()).toEqual(changed);
  },
);

test.each([
  "product",
  "category",
  "order",
  "audit",
  "completion",
  "position drift",
  "count drift",
  "edit drift",
  "create drift",
] as const)(
  "CAT-21/27/34 complete rollback on %s, including expired replacement and safe retry",
  async (mode) => {
    const id = await seed();
    const [member] = await products(id, 3);
    await query("INSERT INTO product_menu VALUES (?,1,1)", member).run();
    const key = uuid();
    const create = mode === "create drift",
      edit = mode === "edit drift" || mode === "count drift";
    const operation =
      "catalog.category." +
      (create ? "create" : edit ? "update" : "delete") +
      ".v1";
    await query(
      "INSERT INTO idempotency_records VALUES (?,?,?, ?,204,NULL,1,2)",
      admin.id,
      operation,
      key,
      "a".repeat(64),
    ).run();
    const before = await state();
    const fault = {
      product:
        "BEFORE UPDATE ON products WHEN OLD.id='" +
        member +
        "' BEGIN SELECT RAISE(IGNORE); END",
      category: "BEFORE UPDATE ON categories BEGIN SELECT RAISE(IGNORE); END",
      order: "BEFORE UPDATE ON menu_order BEGIN SELECT RAISE(IGNORE); END",
      audit: "BEFORE INSERT ON audit_logs BEGIN SELECT RAISE(IGNORE); END",
      completion:
        "BEFORE INSERT ON idempotency_records BEGIN SELECT RAISE(IGNORE); END",
      "position drift":
        "AFTER INSERT ON audit_logs BEGIN UPDATE products SET sort_order=1 WHERE id='" +
        member +
        "'; END",
      "count drift":
        "AFTER INSERT ON audit_logs BEGIN UPDATE products SET category_id=NULL WHERE id='" +
        member +
        "'; END",
      "edit drift":
        "AFTER UPDATE OF description ON categories BEGIN UPDATE categories SET sort_order=123 WHERE id=NEW.id; END",
      "create drift":
        "AFTER INSERT ON categories BEGIN UPDATE products SET category_id=NEW.id WHERE id='" +
        member +
        "'; END",
    };
    const call = () =>
      create
        ? send("POST", collection, { name: "new" }, { key })
        : edit
          ? send(
              "PATCH",
              item(id),
              { expectedVersion: 1, description: "change" },
              { key },
            )
          : send("DELETE", deletion(id), undefined, { key });
    await withFault(fault[mode], async () => {
      await failure(await call(), 503, "SERVICE_UNAVAILABLE");
      expect(await state()).toEqual(before);
    });
    expect((await call()).status).toBe(create ? 201 : edit ? 200 : 204);
    const after = await state();
    expect(after.audits).toHaveLength(1);
    expect(after.records).toHaveLength(1);
    expect(
      Number(after.records[0].expires_at) - Number(after.records[0].created_at),
    ).toBe(86400000);
  },
);

test("CAT-28/29/30/31 replay returns immutable historical responses across sessions and deletion", async () => {
  const key = uuid();
  const fresh = await cookieFor(admin.email);
  const name = "Café";
  const first = await send(
    "POST",
    collection,
    { name: "  " + name + " " },
    { key },
  );
  const text = await first.text();
  const { data } = categoryResponse.parse(JSON.parse(text));
  const id = data.id;
  const original = (await query(
    "SELECT * FROM idempotency_records WHERE key=?",
    key,
  ).first())!;
  expect(original.response_body).toBe(text);
  await products(id, 3);
  const patch = { expectedVersion: 1, name: "Coffee" };
  const change = await send("PATCH", item(id), patch, { key });
  const changeText = await change.text();
  expect(JSON.parse(changeText).data).toMatchObject({
    version: 2,
    productCount: 3,
  });
  const noopKey = uuid();
  const noop = { expectedVersion: 2, description: null };
  const noopText = await (
    await send("PATCH", item(id), noop, { key: noopKey })
  ).text();
  expect(noopText).toBe(changeText);
  await products(id, 1);
  const removed = await send("DELETE", deletion(id, 2), undefined, { key });
  expect(removed.status).toBe(204);
  const after = await state();
  const replay = await send(
    "POST",
    collection,
    { description: null, name },
    { key: key.toUpperCase(), cookie: fresh },
  );
  expect(replay.status).toBe(201);
  expect(replay.headers.get("X-Request-Id")).not.toBe(
    first.headers.get("X-Request-Id"),
  );
  expect(replay.headers.has("Set-Cookie")).toBe(false);
  expect(replay.headers.get("Cache-Control")).toBe("no-store");
  expect(await replay.text()).toBe(text);
  expect(await (await send("PATCH", item(id), patch, { key })).text()).toBe(
    changeText,
  );
  expect(
    await (await send("PATCH", item(id), noop, { key: noopKey })).text(),
  ).toBe(noopText);
  const again = await send("DELETE", deletion(id, 2), undefined, { key });
  expect(again.status).toBe(204);
  expect(await again.text()).toBe("");
  expect(again.headers.get("X-Request-Id")).not.toBe(
    removed.headers.get("X-Request-Id"),
  );
  for (const [method, path, body] of [
    ["POST", collection, { name: "CAFE" }],
    ["POST", collection, { name, description: "new" }],
    ["PATCH", item(id), { ...patch, description: null }],
    ["PATCH", item(uuid()), patch],
    ["DELETE", deletion(id, 1), undefined],
  ] as const)
    await failure(
      await send(method, path, body, { key }),
      409,
      "IDEMPOTENCY_CONFLICT",
    );
  expect(await state()).toEqual(after);
  const other = await staff("admin");
  const independent = await read(
    await send("POST", collection, { name }, { key, cookie: other.cookie }),
    201,
  );
  expect(independent.id).not.toBe(id);
});

test.each(["lost", "unavailable"])(
  "CAT-32/35 real commit, %s acknowledgement or recovery, retry and safe diagnostics",
  async (mode) => {
    let committed = false;
    const database = new Proxy(db, {
      get(target, property) {
        if (property === "batch")
          return async (batch: D1PreparedStatement[]) => {
            await target.batch(batch);
            committed = true;
            throw new Error("private acknowledgement");
          };
        if (property === "prepare" && committed && mode === "unavailable")
          throw new Error("private lookup");
        return Reflect.get(target, property);
      },
    });
    const key = uuid();
    const body = { name: "Private payload" };
    const result = await send("POST", collection, body, { database, key });
    expect(committed).toBe(true);
    const saved = await state();
    if (mode === "lost")
      expect(await result.text()).toBe(saved.records[0].response_body);
    else await failure(result, 503, "SERVICE_UNAVAILABLE");
    const retry = await send("POST", collection, body, { key });
    expect(await retry.text()).toBe(saved.records[0].response_body);
    expect(await state()).toEqual(saved);
    const logs = JSON.stringify([
      vi.mocked(console.info).mock.calls,
      vi.mocked(console.error).mock.calls,
    ]);
    for (const value of [
      body.name,
      key,
      admin.cookie,
      saved.records[0].request_hash,
      "private acknowledgement",
      "private lookup",
      "INSERT INTO",
    ])
      expect(logs).not.toContain(value);
  },
);

test.each(["demote", "revoke", "expire", "inactive"] as const)(
  "CAT-01/33 %s after planning and before replay",
  async (mode) => {
    const { id, cookie } = await staff("admin");
    const key = uuid();
    const body = { name: "First" };
    expect((await send("POST", collection, body, { key, cookie })).status).toBe(
      201,
    );
    const before = await state();
    const sql = {
      demote: "UPDATE staff_users SET role='user' WHERE id=?",
      revoke:
        "DELETE FROM auth_sessions WHERE user_id=(SELECT auth_subject FROM staff_users WHERE id=?)",
      expire:
        "UPDATE auth_sessions SET created_at=1,expires_at=604800001 WHERE user_id=(SELECT auth_subject FROM staff_users WHERE id=?)",
      inactive: "UPDATE staff_users SET is_active=0 WHERE id=?",
    };
    const database = beforeBatch(() => query(sql[mode], id).run());
    const status = mode === "demote" ? 403 : 401;
    const code =
      mode === "demote"
        ? "FORBIDDEN"
        : mode === "expire"
          ? "SESSION_EXPIRED"
          : "UNAUTHENTICATED";
    await failure(
      await send("POST", collection, { name: "Late" }, { database, cookie }),
      status,
      code,
    );
    await failure(
      await send("POST", collection, body, { key, cookie }),
      status,
      code,
    );
    if (mode !== "demote")
      await failure(
        await send("GET", collection, undefined, { cookie }),
        status,
        code,
      );
    expect(await state()).toEqual(before);
  },
);

test("category cleanup restores the singleton and preserves unrelated audit and replay data", async () => {
  const initial = await order();
  const audit = uuid(),
    key = uuid();
  await db.batch([
    query(
      "INSERT INTO audit_logs VALUES (?,?, 'profile.updated',?,?,1)",
      audit,
      admin.id,
      admin.id,
      uuid(),
    ),
    query(
      "INSERT INTO idempotency_records VALUES (?, 'test.stock.increment.v1', ?, ?,204,NULL,1,2)",
      admin.id,
      key,
      "a".repeat(64),
    ),
  ]);
  const created = await read(
    await send("POST", collection, { name: uuid() }),
    201,
  );
  onTestFinished(async () => {
    expect(await order()).toEqual(initial);
    expect(
      await query("SELECT id FROM categories WHERE id=?", created.id).first(),
    ).toBeNull();
    expect(
      await query("SELECT id FROM audit_logs WHERE id=?", audit).first("id"),
    ).toBe(audit);
    expect(
      await query("SELECT key FROM idempotency_records WHERE key=?", key).first(
        "key",
      ),
    ).toBe(key);
  });
  const current = await state();
  expect(current.audits).toHaveLength(1);
  expect(current.records).toHaveLength(1);
});
