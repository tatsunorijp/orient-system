import { expect, test } from "vitest";
import { z } from "zod";
import { maxMenuEntities } from "../packages/catalog/values.ts";
import {
  beforeBatch,
  collection as categories,
  deletion as removeCategory,
  failure,
  item as category,
  order,
  products,
  query,
  seed,
  send,
  state,
  traceDatabase,
  uuid,
  withFault,
} from "./categories-fixture.ts";
import {
  both,
  collection,
  create,
  deletion,
  edit,
  inventory,
  item,
  menu as enabled,
} from "./products-fixture.ts";
import { asset, call, faultBatch, published, upload } from "./media-fixture.ts";
import {
  group,
  menu,
  receipt,
  snapshot,
  submit,
  visible,
} from "./menu-fixture.ts";

// All fillers are active, uncategorized and manually unavailable.
async function fill(count: number) {
  const ids = await products(null, count);
  await query("INSERT INTO product_menu SELECT id,1,0 FROM products").run();
  return ids;
}

async function oneSlot() {
  await seed("Empty");
  await fill(maxMenuEntities - 2);
  const [absent, disabled, historical] = await products(null, 3);
  await query(
    "INSERT INTO product_menu VALUES (?,0,1),(?,1,1)",
    disabled,
    historical,
  ).run();
  await query(
    "UPDATE products SET deleted_at=100 WHERE id=?",
    historical,
  ).run();
  return { absent, disabled };
}

type Addition = "category" | "product" | "enable" | "re-enable";
function add(
  kind: Addition,
  ids: Awaited<ReturnType<typeof oneSlot>>,
  options?: Parameters<typeof send>[3],
) {
  if (kind === "category")
    return send("POST", categories, { name: "New" }, options);
  if (kind === "product") return send("POST", collection, both, options);
  return send(
    "PATCH",
    item(kind === "enable" ? ids.absent : ids.disabled),
    { expectedVersion: 1, ...both },
    options,
  );
}

async function reorderFullMenu(expectedOrderVersion: number) {
  const data = await snapshot();
  expect(data.orderVersion).toBe(expectedOrderVersion);
  expect(data.categories.length + data.products.length).toBe(maxMenuEntities);
  const categories = [...data.categories.map((c) => c.id), null].map((id) =>
    group(
      id,
      ...data.products
        .filter((p) => p.categoryId === id)
        .map((p) => p.id)
        .reverse(),
    ),
  );
  await receipt(
    await submit({ expectedOrderVersion, categories }),
    expectedOrderVersion + 1,
  );
  expect((await snapshot()).products.map((p) => p.id)).toEqual(
    categories.flatMap((g) => g.productIds),
  );
}

const admissions = ({ queries }: ReturnType<typeof traceDatabase>) =>
  queries.filter((q) => q.sql.includes("UNION ALL"));

test.each(["category", "product", "enable", "re-enable"] as const)(
  "MENU-13 %s takes the last slot, supports full reorder and replays before planning",
  async (kind) => {
    const ids = await oneSlot();
    const key = uuid();
    const trace = traceDatabase();
    const first = await add(kind, ids, { ...trace, key });
    const bytes = await first.text();
    expect(first.status, bytes).toBe(
      kind === "category" || kind === "product" ? 201 : 200,
    );
    const checks = admissions(trace);
    expect(checks).toHaveLength(2);
    expect(trace.batches).toHaveLength(1);
    expect(trace.batches[0]).toContain(checks[1]);
    expect(checks[1].values).toContain("MEMBERSHIP_CHANGED");
    await reorderFullMenu(2);
    const saved = await state();
    expect(saved.audits).toHaveLength(2);
    expect(saved.records).toHaveLength(2);
    const replay = traceDatabase();
    const result = await add(kind, ids, { ...replay, key });
    expect(result.status).toBe(first.status);
    expect(await result.text()).toBe(bytes);
    expect(admissions(replay)).toHaveLength(0);
    expect(replay.batches).toHaveLength(0);
    expect(await state()).toEqual(saved);
  },
);

function capacityExceeded(response: Response) {
  z.uuid().parse(response.headers.get("X-Request-Id"));
  return failure(
    response,
    422,
    "MENU_CAPACITY_EXCEEDED",
    "The menu has reached its maximum capacity.",
  );
}

test("MENU-13 known excess is definitive, with no partial configuration, entity, revision, audit or completion", async () => {
  const ids = await oneSlot();
  await seed("Last empty category");
  const before = await state();
  const trace = traceDatabase();
  for (const kind of ["category", "product", "enable", "re-enable"] as const)
    await capacityExceeded(await add(kind, ids, trace));
  await failure(
    await send("POST", categories, { name: " " }, trace),
    422,
    "VALIDATION_ERROR",
  );
  await failure(
    await send("POST", collection, { ...both, categoryId: uuid() }, trace),
    422,
    "VALIDATION_ERROR",
  );
  expect(admissions(trace)).toHaveLength(4);
  expect(trace.batches).toHaveLength(0);
  await failure(
    await send("PATCH", item(ids.absent), {
      expectedVersion: 2,
      menu: enabled,
    }),
    409,
    "VERSION_CONFLICT",
  );
  expect(await state()).toEqual(before);
});

test.each([
  ["category", "category"],
  ["category", "product"],
  ["category", "enable"],
  ["product", "category"],
  ["re-enable", "category"],
] as const)(
  "MENU-13 %s planned before %s takes the final slot",
  async (loser, winner) => {
    const ids = await oneSlot();
    let committed!: Awaited<ReturnType<typeof state>>;
    const database = beforeBatch(async () => {
      const result =
        winner === "category"
          ? await send("POST", categories, { name: "Winner" })
          : await add(winner, ids);
      expect(result.status).toBe(winner === "enable" ? 200 : 201);
      committed = await state();
    });
    await failure(await add(loser, ids, { database }), 409, "CATALOG_CONFLICT");
    expect(await state()).toEqual(committed);
    expect(committed.audits).toHaveLength(1);
    expect(committed.records).toHaveLength(1);
    expect(committed.assertions).toEqual([]);
    await reorderFullMenu(2);
  },
);

test.each(["category", "product", "enable"] as const)(
  "MENU-13 %s checks capacity inside D1 even without revision or destination tail drift",
  async (kind) => {
    const ids = await oneSlot();
    const database = beforeBatch(async () => {
      if (kind === "category")
        await query(
          "UPDATE product_menu SET is_enabled=1 WHERE product_id=?",
          ids.disabled,
        ).run();
      else await seed("Imported");
    });
    await failure(await add(kind, ids, { database }), 409, "CATALOG_CONFLICT");
    const saved = await state();
    expect(saved.revision.order_version).toBe(1);
    expect(saved.audits).toEqual([]);
    expect(saved.records).toEqual([]);
    await reorderFullMenu(1);
  },
);

test("MENU-13 late failure restores the last slot and a lost acknowledgement recovers its single winner", async () => {
  const ids = await oneSlot();
  const before = await state();
  await withFault(
    "BEFORE INSERT ON idempotency_records BEGIN SELECT RAISE(ABORT,'private'); END",
    async () => {
      await failure(await add("enable", ids), 503, "SERVICE_UNAVAILABLE");
    },
  );
  expect(await state()).toEqual(before);
  const key = uuid();
  const result = await add("enable", ids, {
    key,
    database: faultBatch("business", "lost"),
  });
  expect(result.status).toBe(200);
  const saved = await state();
  expect(saved.audits).toHaveLength(1);
  expect(saved.records).toMatchObject([
    { key, response_body: await result.text() },
  ]);
  await reorderFullMenu(2);
});

test("MENU-13 lost acknowledgement and unavailable lookup leave the last slot uncertain until replay", async () => {
  const ids = await oneSlot();
  const key = uuid();
  await failure(
    await add("product", ids, {
      key,
      database: faultBatch("business", "offline"),
    }),
    503,
    "SERVICE_UNAVAILABLE",
  );
  const committed = await state();
  expect(committed.revision.order_version).toBe(2);
  expect(committed.audits).toHaveLength(1);
  expect(committed.records).toHaveLength(1);
  const replay = await add("product", ids, { key });
  expect(replay.status).toBe(201);
  expect(await replay.text()).toBe(committed.records[0].response_body);
  expect(await state()).toEqual(committed);
});

test("MENU-13 full menu permits field edits, a move and non-menu creation while publication follows stock and availability", async () => {
  const a = await seed("A"),
    b = await seed("B");
  await fill(maxMenuEntities - 3);
  const p = await create({ ...both, categoryId: a });
  const image = await asset(await upload());
  const trace = traceDatabase();
  const outside = await create({ name: "Supply" }, trace);
  expect(outside.menu).toBeNull();
  expect(
    (
      await send(
        "PATCH",
        category(a),
        { expectedVersion: 1, name: "Renamed" },
        trace,
      )
    ).status,
  ).toBe(200);
  const sold = await edit(
    p.id,
    1,
    {
      name: "Tea",
      salePrice: 12,
      imageKey: image.key,
      inventory: { stockQuantity: 0 },
      menu: { isAvailable: true },
    },
    trace,
  );
  expect(sold).toMatchObject({
    version: 2,
    stockStatus: "out_of_stock",
    imageKey: image.key,
  });
  async function publication(show: boolean) {
    expect((await visible()).products.map((product) => product.id)).toEqual(
      show ? [p.id] : [],
    );
    expect((await call("GET", published(image.key))).status).toBe(
      show ? 200 : 404,
    );
  }
  await publication(false);
  await capacityExceeded(await send("POST", collection, both));
  await edit(p.id, 2, { inventory }, trace);
  await publication(true);
  await edit(p.id, 3, { menu: { isAvailable: false } }, trace);
  await publication(false);
  expect((await order())?.order_version).toBe(2);
  const moved = await edit(p.id, 4, { categoryId: b }, trace);
  expect(moved).toMatchObject({
    version: 5,
    categoryId: b,
    name: "Tea",
    salePrice: 12,
  });
  expect(admissions(trace)).toHaveLength(0);
  const data = await snapshot();
  expect(data.orderVersion).toBe(3);
  expect(data.products).toHaveLength(maxMenuEntities - 2);
  expect(data.products[0]).toEqual(moved);
  await reorderFullMenu(3);
});

test("MENU-13 oversized import permits recovery, and freed slots admit deliberate new actions", async () => {
  const a = await seed("A");
  const [x, y, z] = await fill(maxMenuEntities + 1);
  const trace = traceDatabase();
  const body = { name: "New" };
  const rejected = uuid();
  await capacityExceeded(
    await send("POST", categories, body, { key: rejected }),
  );
  await failure(await send("GET", menu), 503, "SERVICE_UNAVAILABLE");
  await create({ name: "Off menu" }, trace);
  await edit(x, 1, { categoryId: a, name: "Moved" }, trace);
  await edit(y, 1, { menu: { isEnabled: false } }, trace);
  await capacityExceeded(await send("POST", collection, both));
  expect(
    (await send("DELETE", removeCategory(a), undefined, trace)).status,
  ).toBe(204);
  expect((await snapshot()).products).toHaveLength(maxMenuEntities);
  expect((await send("DELETE", deletion(z), undefined, trace)).status).toBe(
    204,
  );
  expect(admissions(trace)).toHaveLength(0);
  const fresh = uuid();
  expect((await send("POST", categories, body, { key: fresh })).status).toBe(
    201,
  );
  const saved = await state();
  expect(saved.records.map((r) => r.key)).not.toContain(rejected);
  expect(saved.records.at(-1)?.key).toBe(fresh);
  await reorderFullMenu(6);
});
