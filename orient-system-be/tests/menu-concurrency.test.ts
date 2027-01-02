import { test, expect, vi } from "vitest";
import { db } from "./harness.ts";
import {
  admin,
  query,
  order,
  failure,
  state,
  withFault,
  send,
  uuid,
  seed,
  products,
  collection,
  item,
  deletion,
} from "./categories-fixture.ts";
import {
  create,
  edit,
  both,
  deletion as removeProduct,
} from "./products-fixture.ts";
import { asset, upload, intercept } from "./media-fixture.ts";
import {
  sample,
  submit,
  onCommit,
  receipt,
  group,
  request,
} from "./menu-fixture.ts";

test.each([
  "create category",
  "delete category",
  "create member",
  "delete member",
  "enable",
  "disable",
  "move",
  "rename",
  "price",
  "name",
  "stock",
  "availability",
  "image",
])("MENU-08 %s wins after planning without a lost update", async (mode) => {
  const { a, b, x, change } = await sample();
  const destination = await create({
    name: "Hidden",
    salePrice: 1,
    menu: { isEnabled: false },
  });
  const image = mode === "image" ? await asset(await upload()) : null;
  const initial = await order();
  let winner: Awaited<ReturnType<typeof state>> | undefined;
  const database = onCommit(async (statements) => {
    switch (mode) {
      case "create category":
        expect((await send("POST", collection, { name: "Soup" })).status).toBe(
          201,
        );
        break;
      case "delete category":
        expect((await send("DELETE", deletion(a))).status).toBe(204);
        break;
      case "create member":
        await create({ ...both, categoryId: b });
        break;
      case "delete member":
        expect((await send("DELETE", removeProduct(x))).status).toBe(204);
        break;
      case "enable":
        await edit(destination.id, 1, { menu: { isEnabled: true } });
        break;
      case "disable":
        await edit(x, 1, { menu: { isEnabled: false } });
        break;
      case "move":
        await edit(x, 1, { categoryId: b });
        break;
      case "rename":
        expect(
          (await send("PATCH", item(a), { expectedVersion: 1, name: "New" }))
            .status,
        ).toBe(200);
        break;
      case "price":
        await edit(x, 1, { salePrice: 1234 });
        break;
      case "name":
        await edit(x, 1, { name: "New" });
        break;
      case "stock":
        await edit(x, 1, { inventory: both.inventory });
        break;
      case "availability":
        await edit(x, 1, { menu: { isAvailable: false } });
        break;
      case "image":
        await edit(x, 1, { imageKey: image!.key });
        break;
    }
    winner = await state();
    return db.batch(statements);
  });
  const structural = ![
    "rename",
    "price",
    "name",
    "stock",
    "availability",
    "image",
  ].includes(mode);
  await failure(
    await submit(change, { database }),
    409,
    structural ? "VERSION_CONFLICT" : "CATALOG_CONFLICT",
  );
  expect(await state()).toEqual(winner);
  expect((await order())?.order_version).toBe(
    initial!.order_version + Number(structural),
  );
  if (!structural) {
    await receipt(await submit(change), 2);
    const saved = await state();
    expect(saved.menu).toEqual(winner!.menu);
    expect(saved.inventory).toEqual(winner!.inventory);
    for (const [i, p] of saved.products.entries())
      expect(p).toEqual({
        ...winner!.products[i],
        version: p.version,
        sort_order: p.sort_order,
        last_updated_at: p.last_updated_at,
      });
  }
});

test.each(["same key", "different key", "different input"])(
  "MENU-08 competing reorder with %s",
  async (mode) => {
    const { change, original } = await sample();
    const key = uuid();
    let winner: Response | undefined;
    const database = onCommit(async (statements) => {
      winner = await submit(change, { key });
      return db.batch(statements);
    });
    const response = await submit(
      mode === "different input" ? original : change,
      { key: mode === "different key" ? uuid() : key, database },
    );
    const bytes = await receipt(winner!, 2);
    if (mode === "same key") expect(await response.text()).toBe(bytes);
    else
      await failure(
        response,
        409,
        mode === "different key" ? "VERSION_CONFLICT" : "IDEMPOTENCY_CONFLICT",
      );
    const saved = await state();
    expect(saved.audits).toHaveLength(1);
    expect(saved.records).toHaveLength(1);
    expect(saved.revision.order_version).toBe(2);
  },
);

test.each([
  "group",
  "swap",
  "extra",
  "position",
  "time",
  "noop",
  "role",
  "revoked",
  "expired",
])("MENU-08 detects %s drift even at the same revision", async (mode) => {
  const { original, change, x, b } = await sample();
  const [other] = await products(null, 1);
  let winner: Awaited<ReturnType<typeof state>> | undefined;
  const database = onCommit(async (statements) => {
    switch (mode) {
      case "group":
        await query("UPDATE products SET category_id=? WHERE id=?", b, x).run();
        break;
      case "swap":
        await query(
          "UPDATE product_menu SET is_enabled=0 WHERE product_id=?",
          x,
        ).run();
        await query("INSERT INTO product_menu VALUES(?,1,1)", other).run();
        break;
      case "extra":
        await seed();
        break;
      case "position":
        await query("UPDATE products SET sort_order=99 WHERE id=?", x).run();
        break;
      case "time":
        await query(
          "UPDATE menu_order SET last_updated_at=last_updated_at+1",
        ).run();
        break;
      case "noop":
        await query("UPDATE categories SET sort_order=77 WHERE id=?", b).run();
        break;
      case "role":
        await query(
          "UPDATE staff_users SET role='user' WHERE id=?",
          admin.id,
        ).run();
        break;
      case "revoked":
        await query(
          "UPDATE staff_users SET access_version=access_version+1 WHERE id=?",
          admin.id,
        ).run();
        break;
      case "expired":
        await query(
          "UPDATE auth_sessions SET created_at=1,expires_at=604800001 WHERE user_id=(SELECT auth_subject FROM staff_users WHERE id=?)",
          admin.id,
        ).run();
        break;
    }
    winner = await state();
    return db.batch(statements);
  });
  const response = await submit(mode === "noop" ? original : change, {
    database,
  });
  if (mode === "role") await failure(response, 403, "FORBIDDEN");
  else if (mode === "revoked" || mode === "expired")
    await failure(
      response,
      401,
      mode === "expired" ? "SESSION_EXPIRED" : "UNAUTHENTICATED",
    );
  else await failure(response, 409, "CATALOG_CONFLICT");
  expect(await state()).toEqual(winner);
});

test("MENU-08/09 final chunk drift and late failures invalidate the entire batch", async () => {
  const a = await seed();
  const ids = await products(a, 1200);
  await query("INSERT INTO product_menu SELECT id,1,1 FROM products").run();
  const body = request(group(a, ...ids.toReversed()));
  const database = onCommit(async (statements) => {
    await query("UPDATE products SET version=2 WHERE id=?", ids.at(-1)).run();
    return db.batch(statements);
  });
  await failure(await submit(body, { database }), 409, "CATALOG_CONFLICT");
  const saved = await state();
  await withFault(
    `AFTER INSERT ON audit_logs BEGIN UPDATE products SET sort_order=999 WHERE id='${ids.at(-1)}'; END`,
    async () => {
      await failure(await submit(body), 503, "SERVICE_UNAVAILABLE");
    },
  );
  expect(await state()).toEqual(saved);
});

test.each([
  "BEFORE UPDATE ON menu_order BEGIN SELECT RAISE(ABORT,'private'); END",
  "BEFORE UPDATE ON categories BEGIN SELECT RAISE(IGNORE); END",
  "BEFORE UPDATE ON products BEGIN SELECT RAISE(ABORT,'private'); END",
  "BEFORE INSERT ON audit_logs BEGIN SELECT RAISE(IGNORE); END",
  "AFTER INSERT ON audit_logs BEGIN UPDATE products SET sort_order=42; END",
  "AFTER INSERT ON audit_logs BEGIN UPDATE product_menu SET is_enabled=0; END",
  "AFTER INSERT ON audit_logs BEGIN UPDATE product_menu SET is_available=0; END",
  "AFTER INSERT ON audit_logs BEGIN UPDATE categories SET version=version+1; END",
  "AFTER INSERT ON audit_logs BEGIN UPDATE menu_order SET order_version=99; END",
  "BEFORE INSERT ON idempotency_records BEGIN SELECT RAISE(IGNORE); END",
  "BEFORE INSERT ON idempotency_records BEGIN SELECT RAISE(ABORT,'private'); END",
])("MENU-09 rollback on %s", async (trigger) => {
  const { change } = await sample();
  const before = await state();
  await withFault(trigger, async () => {
    await failure(await submit(change), 503, "SERVICE_UNAVAILABLE");
    expect(await state()).toEqual(before);
  });
});

test("MENU-09 planning failure and invalid clock have no effects", async () => {
  const { change } = await sample();
  const before = await state();
  const database = intercept(db, {
    async batch() {
      throw new Error("private read");
    },
  });
  await failure(await submit(change, { database }), 503, "SERVICE_UNAVAILABLE");
  const clock = vi.spyOn(Date, "now").mockReturnValue(NaN);
  try {
    await failure(await submit(change), 503, "SERVICE_UNAVAILABLE");
  } finally {
    clock.mockRestore();
  }
  expect(await state()).toEqual(before);
});

test.each(["recover", "offline", "denied"])(
  "MENU-09 lost acknowledgement after real commit, %s",
  async (mode) => {
    const { change } = await sample();
    let committed = false;
    const database = intercept(
      onCommit(async (statements) => {
        await db.batch(statements);
        committed = true;
        if (mode === "denied")
          await query(
            "UPDATE staff_users SET role='user' WHERE id=?",
            admin.id,
          ).run();
        throw new Error("private acknowledgement");
      }),
      {
        prepare(sql) {
          if (committed && mode === "offline")
            throw new Error("private lookup");
          return db.prepare(sql);
        },
      },
    );
    const key = uuid();
    const result = await submit(change, { key, database });
    expect(committed).toBe(true);
    if (mode === "recover") await receipt(result, 2);
    else if (mode === "offline")
      await failure(result, 503, "SERVICE_UNAVAILABLE");
    else await failure(result, 403, "FORBIDDEN");
    const saved = await state();
    expect(saved.audits).toHaveLength(1);
    expect(saved.records).toHaveLength(1);
    await query(
      "UPDATE staff_users SET role='admin' WHERE id=?",
      admin.id,
    ).run();
    await receipt(await submit(change, { key }), 2);
    expect(await state()).toEqual(saved);
    const log = JSON.stringify([
      vi.mocked(console.info).mock.calls,
      vi.mocked(console.error).mock.calls,
    ]);
    for (const value of [
      "private acknowledgement",
      "private lookup",
      admin.cookie,
      key,
    ])
      expect(log).not.toContain(value);
  },
);
