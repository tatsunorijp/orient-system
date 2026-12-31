import { expect, test, vi } from "vitest";
import { db, cookieFor } from "./harness.ts";
import {
  admin,
  beforeBatch,
  staff,
  seed,
  send,
  query,
  state,
  uuid,
  failure,
  item as category,
  deletion as deleteCategory,
} from "./categories-fixture.ts";
import {
  both,
  collection,
  create,
  deletion,
  item,
  read,
} from "./products-fixture.ts";

test("PROD-15 replay every original snapshot after edits, rename, soft deletion and loss of reference", async () => {
  const categoryId = await seed("Drinks");
  const key = uuid(),
    noopKey = uuid();
  const body = {
    name: "  Tea  ",
    salePrice: 0,
    menu: { isEnabled: true },
    inventory: { unit: "l", isEnabled: true, stockQuantity: 0.1 },
    categoryId,
  };
  const first = await send("POST", collection, body, { key });
  const bytes = await first.clone().text();
  const { id } = await read(first, 201);
  const patch = {
    expectedVersion: 1,
    inventory: { stockQuantity: 0 },
    subtitle: "Green",
  };
  const change = await send("PATCH", item(id), patch, { key });
  const changed = await change.clone().text();
  expect(await read(change)).toMatchObject({
    categoryName: "Drinks",
    version: 2,
    stockStatus: "out_of_stock",
  });
  const noop = { expectedVersion: 2, subtitle: "Green" };
  const noopResult = await send("PATCH", item(id), noop, { key: noopKey });
  const originalNoop = await noopResult.text();
  expect(noopResult.status).toBe(200);
  expect(
    (
      await send("PATCH", category(categoryId), {
        expectedVersion: 1,
        name: "New",
      })
    ).status,
  ).toBe(200);
  expect(
    (await send("DELETE", deletion(id, 2), undefined, { key })).status,
  ).toBe(204);
  expect((await send("DELETE", deleteCategory(categoryId, 2))).status).toBe(
    204,
  );
  const saved = await state();
  expect(saved.records.filter((row) => row.key === key)).toHaveLength(3);
  for (const row of saved.records)
    expect(Number(row.expires_at) - Number(row.created_at)).toBe(86400000);
  const fresh = await cookieFor(admin.email);
  const replay = await send(
    "POST",
    collection,
    {
      ...body,
      name: "Tea",
      categoryId: categoryId.toUpperCase(),
      description: null,
      menu: { isAvailable: true, isEnabled: true },
      inventory: { ...body.inventory, minimumStock: null },
    },
    { key: key.toUpperCase(), cookie: fresh },
  );
  expect(replay.status).toBe(201);
  expect(replay.headers.get("X-Request-Id")).not.toBe(
    first.headers.get("X-Request-Id"),
  );
  expect(await replay.text()).toBe(bytes);
  expect(
    await (await send("PATCH", item(id.toUpperCase()), patch, { key })).text(),
  ).toBe(changed);
  expect(
    await (await send("PATCH", item(id), noop, { key: noopKey })).text(),
  ).toBe(originalNoop);
  const removed = await send("DELETE", deletion(id, 2), undefined, { key });
  expect(removed.status).toBe(204);
  expect(await removed.text()).toBe("");
  for (const [method, path, input] of [
    ["POST", collection, { ...body, salePrice: 1 }],
    ["PATCH", item(id), { ...patch, description: null }],
    [
      "PATCH",
      item(id),
      { ...patch, inventory: { stockQuantity: 0, minimumStock: null } },
    ],
    ["PATCH", item(uuid()), patch],
    ["DELETE", deletion(id, 3), undefined],
  ] as const)
    await failure(
      await send(method, path, input, { key }),
      409,
      "IDEMPOTENCY_CONFLICT",
    );
  expect(await state()).toEqual(saved);
  const other = await staff("admin");
  expect((await create(both, { key, cookie: other.cookie })).id).not.toBe(id);
});

test("PROD-15 expired key is replaced only by a successful commit", async () => {
  const key = uuid();
  const first = await create(both, { key });
  await query(
    "UPDATE idempotency_records SET created_at=round(unixepoch('subsec')*1000)-86400000,expires_at=round(unixepoch('subsec')*1000) WHERE key=?",
    key,
  ).run();
  const expired = await state();
  await failure(
    await send("POST", collection, { ...both, categoryId: uuid() }, { key }),
    422,
    "VALIDATION_ERROR",
  );
  expect(await state()).toEqual(expired);
  const next = await create({ name: "New" }, { key });
  expect(next.id).not.toBe(first.id);
  const after = await state();
  expect(after.products).toHaveLength(2);
  expect(after.records).toHaveLength(1);
  expect(after.records[0].request_hash).not.toEqual(
    expired.records[0].request_hash,
  );
});

test.each([true, false])(
  "PROD-15 contested create with matching input %s resolves the authoritative winner",
  async (match) => {
    const key = uuid();
    let winner!: Response;
    const database = beforeBatch(async () => {
      winner = await send("POST", collection, both, { key });
    });
    const res = await send(
      "POST",
      collection,
      match ? both : { name: "Late" },
      { database, key },
    );
    expect(winner.status).toBe(201);
    if (match) expect(await res.text()).toBe(await winner.text());
    else await failure(res, 409, "IDEMPOTENCY_CONFLICT");
    const after = await state();
    for (const rows of [
      after.records,
      after.products,
      after.audits,
      after.inventory,
      after.menu,
    ])
      expect(rows).toHaveLength(1);
  },
);

test.each([true, false])(
  "PROD-15/16 actual commit with lost acknowledgement, recovery available %s",
  async (available) => {
    let committed = false;
    const database = new Proxy(db, {
      get(target, property) {
        if (property === "batch")
          return async (statements: D1PreparedStatement[]) => {
            await target.batch(statements);
            committed = true;
            throw new Error("private acknowledgement");
          };
        if (committed && !available && property === "prepare")
          throw new Error("private lookup");
        return Reflect.get(target, property);
      },
    });
    const key = uuid();
    const res = await send("POST", collection, both, { key, database });
    expect(committed).toBe(true);
    const after = await state();
    if (available)
      expect(await res.text()).toBe(after.records[0].response_body);
    else await failure(res, 503, "SERVICE_UNAVAILABLE");
    const retry = await send("POST", collection, both, { key });
    expect(await retry.text()).toBe(after.records[0].response_body);
    expect(await state()).toEqual(after);
    const logs = JSON.stringify([
      vi.mocked(console.info).mock.calls,
      vi.mocked(console.error).mock.calls,
    ]);
    for (const value of [
      "private lookup",
      "private acknowledgement",
      "INSERT INTO",
      admin.cookie,
      key,
      both.name,
      after.records[0].request_hash,
    ])
      expect(logs).not.toContain(value);
  },
);
