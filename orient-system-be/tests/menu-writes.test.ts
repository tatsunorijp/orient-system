import { expect, test } from "vitest";
import {
  admin,
  collection,
  read,
  failure,
  query,
  state,
  uuid,
  order,
  send,
  products,
  staff,
} from "./categories-fixture.ts";
import { asset, upload } from "./media-fixture.ts";
import { maxTimestampMs } from "../packages/catalog/values.ts";
import { create, edit, list, deletion, both } from "./products-fixture.ts";
import {
  sample,
  group,
  receipt,
  request,
  snapshot,
  submit,
  visible,
} from "./menu-fixture.ts";

test("MENU-06 combined replacement changes each stored position once and preserves nonmembers", async () => {
  const { a, b, x, y, u, v, change } = await sample();
  await products(b, 2);
  await query(
    "UPDATE products SET deleted_at=100 WHERE rowid=(SELECT max(rowid) FROM products)",
  ).run();
  await query("UPDATE products SET sort_order=100 WHERE id=?", y).run();
  await query(
    "UPDATE product_menu SET is_available=0 WHERE product_id=?",
    x,
  ).run();
  await query("INSERT INTO product_inventory VALUES(?,1,'kg',0,20)", u).run();
  const before = await state();
  await receipt(await submit(change), 2);
  const after = await state();
  const time = after.revision.last_updated_at;
  expect(time).toBeGreaterThanOrEqual(
    before.revision.last_updated_at as number,
  );
  const changed = (row: Record<string, unknown>, sort_order: number) => ({
    ...row,
    version: 2,
    sort_order,
    last_updated_at: time,
  });
  expect(after.categories).toEqual([
    changed(before.categories[0], 200),
    changed(before.categories[1], 100),
  ]);
  expect(after.products).toEqual([
    changed(before.products[0], 200),
    before.products[1],
    changed(before.products[2], 200),
    changed(before.products[3], 100),
    ...before.products.slice(4),
  ]);
  expect(after.menu).toEqual(before.menu);
  expect(after.inventory).toEqual(before.inventory);
  expect(after.records).toMatchObject([
    {
      operation: "catalog.menu.reorder.v1",
      response_body: '{"data":{"orderVersion":2}}',
    },
  ]);
  expect(after.audits).toMatchObject([
    { action: "menu.reordered", resource_id: "1" },
  ]);
  const data = await snapshot();
  expect(data.categories.map((c) => c.id)).toEqual([b, a]);
  expect(data.products.map((p) => p.id)).toEqual([y, x, v, u]);
  expect((await visible()).products.map((p) => p.id)).toEqual([y, v]);
  expect((await list()).data.map((p) => p.id)).toEqual(
    after.products
      .filter((p) => p.deleted_at === null)
      .map((p) => p.id)
      .sort(),
  );
});

test("MENU-07 empty and sparse no-ops persist only completion, even at a revision ceiling", async () => {
  await receipt(await submit(request()), 1);
  const { original, change } = await sample();
  await query(
    "UPDATE menu_order SET order_version=?",
    Number.MAX_SAFE_INTEGER,
  ).run();
  original.expectedOrderVersion = change.expectedOrderVersion =
    Number.MAX_SAFE_INTEGER;
  const before = await state();
  await receipt(await submit(original), Number.MAX_SAFE_INTEGER);
  const saved = await state();
  expect(saved).toEqual({
    ...before,
    records: [
      ...before.records,
      expect.objectContaining({ response_status: 200 }),
    ],
  });
  await failure(await submit(change), 503, "SERVICE_UNAVAILABLE");
  expect(await state()).toEqual(saved);
});

test("MENU-06 category-only and group-only moves preserve other sequences, including ties and images", async () => {
  const { a, b, original, x, y, u, v } = await sample();
  const image = await asset(await upload());
  await query(
    "UPDATE products SET image_key=?,image_url=?,sort_order=1 WHERE category_id=?",
    image.key,
    image.url,
    a,
  ).run();
  await query("UPDATE categories SET sort_order=0").run();
  const [first, second] = [a, b].sort();
  const tied = [x, y].sort();
  const current = [first, second].map((id) =>
    group(id, ...(id === a ? tied : [])),
  );
  const before = await state();
  await receipt(await submit(request(...current, group(null, u, v))), 1);
  const noop = await state();
  expect(noop.products).toEqual(before.products);
  expect(noop.categories).toEqual(before.categories);
  expect(noop.audits).toEqual(before.audits);
  const reverse = request(...current.reverse(), group(null, u, v));
  await receipt(await submit(reverse), 2);
  const after = await state();
  expect(after.products).toEqual(before.products);
  expect(after.categories.map((c) => c.version)).toEqual([2, 2]);
  reverse.expectedOrderVersion = 2;
  reverse.categories.find((g) => g.categoryId === a)!.productIds.reverse();
  await receipt(await submit(reverse), 3);
  const final = await state();
  expect(final.categories).toEqual(after.categories);
  expect(final.products.slice(2)).toEqual(before.products.slice(2));
  for (const p of final.products.slice(0, 2))
    expect(p).toMatchObject({
      version: 2,
      image_key: image.key,
      image_url: image.url,
      category_id: a,
    });
  await failure(await submit(original), 409, "VERSION_CONFLICT");
});

test("MENU-06 normal appends, re-enable, move, delete and alphabetical lists still work after a reorder", async () => {
  const { a, b, change } = await sample();
  await receipt(await submit(change), 2);
  const c = await read(await send("POST", collection, { name: "B" }), 201);
  expect(c.sortOrder).toBe(300);
  expect(
    (
      (await (await send("GET", collection)).json()) as {
        data: { name: string }[];
      }
    ).data.map((r) => r.name),
  ).toEqual(["A", "B", "Z"]);
  const first = await create({ ...both, categoryId: a });
  expect(first.sortOrder).toBe(300);
  await edit(first.id, 1, { menu: { isEnabled: false } });
  const second = await create({ ...both, categoryId: a });
  expect(second.sortOrder).toBe(300);
  expect(
    (await edit(first.id, 2, { menu: { isEnabled: true } })).sortOrder,
  ).toBe(400);
  expect((await edit(first.id, 3, { categoryId: b })).sortOrder).toBe(100);
  expect((await send("DELETE", deletion(first.id, 4))).status).toBe(204);
  expect((await order())?.order_version).toBe(9);
  expect((await snapshot()).products.some((p) => p.id === first.id)).toBe(
    false,
  );
});

test("MENU-06/09 changed rows share monotonic time, overflow fails without touching state", async () => {
  const { change, x } = await sample();
  await query(
    "UPDATE products SET version=?,last_updated_at=? WHERE id=?",
    Number.MAX_SAFE_INTEGER,
    maxTimestampMs,
    x,
  ).run();
  const saved = await state();
  await failure(await submit(change), 503, "SERVICE_UNAVAILABLE");
  expect(await state()).toEqual(saved);
  await query("UPDATE products SET version=2 WHERE id=?", x).run();
  await receipt(await submit(change), 2);
  const final = await state();
  for (const row of [...final.categories, ...final.products, final.revision])
    expect(row.last_updated_at).toBe(maxTimestampMs);
});

test("MENU-07 historical replay, significant arrays, canonical objects, actor scope, denied roles and expiry", async () => {
  const { change, original } = await sample();
  const key = uuid();
  const bytes = await receipt(await submit(change, { key }), 2);
  const stale = await submit(change);
  await failure(stale, 409, "VERSION_CONFLICT");
  const other = await staff("owner");
  await receipt(
    await submit(
      { ...original, expectedOrderVersion: 2 },
      { key, cookie: other.cookie },
    ),
    3,
  );
  const canonical = {
    categories: change.categories.map((g) => ({
      productIds: g.productIds.map((id) => id.toUpperCase()),
      categoryId: g.categoryId?.toUpperCase() ?? null,
    })),
    expectedOrderVersion: 1,
  };
  expect(await (await submit(canonical, { key })).text()).toBe(bytes);
  for (const input of [original, { ...change, expectedOrderVersion: 3 }])
    await failure(await submit(input, { key }), 409, "IDEMPOTENCY_CONFLICT");
  const saved = await state();
  expect(saved.records).toHaveLength(2);
  for (const row of saved.records)
    expect(Number(row.expires_at) - Number(row.created_at)).toBe(86400000);
  await query("UPDATE staff_users SET role='user' WHERE id=?", admin.id).run();
  await failure(await submit(change, { key }), 403, "FORBIDDEN");
  await query("UPDATE staff_users SET role='admin' WHERE id=?", admin.id).run();
  await query(
    "UPDATE auth_sessions SET created_at=1,expires_at=604800001 WHERE user_id=(SELECT auth_subject FROM staff_users WHERE id=?)",
    admin.id,
  ).run();
  await failure(await submit(change, { key }), 401, "SESSION_EXPIRED");
  await query(
    "DELETE FROM auth_sessions WHERE user_id=(SELECT auth_subject FROM staff_users WHERE id=?)",
    admin.id,
  ).run();
  await failure(await submit(change, { key }), 401, "UNAUTHENTICATED");
  expect(await state()).toEqual(saved);
  await query(
    "UPDATE idempotency_records SET created_at=round(unixepoch('subsec')*1000)-86400000,expires_at=round(unixepoch('subsec')*1000) WHERE actor_id=?",
    other.id,
  ).run();
  await receipt(
    await submit(
      { ...change, expectedOrderVersion: 3 },
      { key, cookie: other.cookie },
    ),
    4,
  );
  expect((await state()).records).toHaveLength(2);
});
