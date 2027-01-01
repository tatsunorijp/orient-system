import { cleanupMedia } from "../apps/api/src/modules/catalog/index.ts";
import { expect, test, vi } from "vitest";
import { publiclyVisible } from "../apps/api/src/modules/catalog/domain/product.ts";
import { env } from "./harness.ts";
import {
  admin,
  uuid,
  order,
  failure,
  send,
  query,
  beforeBatch,
  withFault,
  state,
} from "./categories-fixture.ts";
import {
  asset,
  bytes,
  call,
  effects,
  faultBatch,
  intercept,
  item,
  once,
  png,
  published,
  retired,
  unavailable,
  upload,
} from "./media-fixture.ts";
import {
  collection,
  create,
  deletion,
  edit,
  item as product,
  inventory,
  read,
} from "./products-fixture.ts";

const visible = {
  name: "Tea",
  salePrice: 0,
  menu: { isEnabled: true, isAvailable: true },
};

test("MEDIA-09 image-only and combined product changes guard the server pair, version, configuration and replay", async () => {
  const first = await asset(await upload());
  const next = await asset(await upload());
  const p = await create({ ...visible, imageKey: first.key });
  expect(p).toMatchObject({
    imageKey: first.key,
    imageUrl: first.url,
    version: 1,
  });
  const initial = await order();
  const body = { expectedVersion: 1, imageKey: next.key };
  const key = uuid();
  const replace = () => send("PATCH", product(p.id), body, { key });
  const updated = await read(await replace());
  expect(updated).toMatchObject({
    imageKey: next.key,
    imageUrl: next.url,
    version: 2,
  });
  const saved = await state();
  expect(await edit(p.id, 2, { imageKey: next.key })).toEqual(updated);
  expect((await state()).audits).toEqual(saved.audits);
  await failure(
    await send("PATCH", product(p.id), body),
    409,
    "VERSION_CONFLICT",
  );
  expect(await edit(p.id, 2, { description: "Cup" })).toMatchObject({
    imageKey: next.key,
    imageUrl: next.url,
    version: 3,
  });
  expect(await edit(p.id, 3, { imageKey: null })).toMatchObject({
    imageKey: null,
    imageUrl: null,
    version: 4,
  });
  expect(await order()).toEqual(initial);
  expect(await read(await replace())).toEqual(updated);
  expect((await read(await send("GET", product(p.id)))).imageKey).toBeNull();
  expect(await bytes(first.key)).toEqual(png);
  expect(await bytes(next.key)).toEqual(png);
  const combined = {
    imageKey: first.key,
    menu: { isEnabled: false },
    inventory,
  };
  const before = await state();
  await withFault(
    "BEFORE INSERT ON product_inventory BEGIN SELECT RAISE(IGNORE); END",
    async () => {
      await unavailable(
        await send("PATCH", product(p.id), { expectedVersion: 4, ...combined }),
      );
    },
  );
  expect(await state()).toEqual(before);
  expect(await edit(p.id, 4, combined)).toMatchObject({
    imageKey: first.key,
    imageUrl: first.url,
    version: 5,
    menu: { isEnabled: false },
    inventory,
  });
  expect((await order())!.order_version).toBe(initial!.order_version + 1);
  expect(
    await query(
      "SELECT count(*) FROM audit_logs WHERE resource_id=? AND action='product.updated'",
      p.id,
    ).raw(),
  ).toEqual([[4]]);
});

test.each(["POST", "PATCH"])(
  "MEDIA-10 %s association loses to confirmed retirement and can't leave a dangling reference",
  async (method) => {
    const image = await asset(await upload());
    const p = await create(visible);
    const database = beforeBatch(async () =>
      expect((await call("DELETE", item(image.key))).status).toBe(204),
    );
    const post = method === "POST";
    const body = post
      ? { name: "Another", imageKey: image.key }
      : { expectedVersion: 1, imageKey: image.key };
    await failure(
      await send(method, post ? collection : product(p.id), body, { database }),
      409,
      "CATALOG_CONFLICT",
    );
    expect((await state()).products).toMatchObject([
      { image_key: null, version: 1 },
    ]);
    expect(await effects()).toEqual(retired);
    await failure(
      await send(method, post ? collection : product(p.id), body),
      422,
      "VALIDATION_ERROR",
    );
  },
);

test.each(["POST", "PATCH"])(
  "MEDIA-10 %s association wins, both live and historical rows prevent deletion",
  async (method) => {
    const image = await asset(await upload());
    const p = await create(visible);
    let id = p.id;
    const database = beforeBatch(async () => {
      if (method === "POST")
        id = (await create({ ...visible, imageKey: image.key })).id;
      else await edit(id, 1, { imageKey: image.key });
    });
    const key = uuid();
    await failure(
      await call("DELETE", item(image.key), undefined, { database, key }),
      409,
      "MEDIA_IN_USE",
    );
    expect((await cleanupMedia(env)).claimed).toBe(0);
    expect(
      (await send("DELETE", deletion(id, method === "POST" ? 1 : 2))).status,
    ).toBe(204);
    await failure(
      await call("DELETE", item(image.key), undefined, { key }),
      409,
      "MEDIA_IN_USE",
    );
    expect(
      await query(
        "SELECT image_key,image_url FROM products WHERE id=? AND deleted_at IS NOT NULL",
        id,
      ).raw(),
    ).toEqual([[image.key, image.url]]);
    await failure(await call("GET", published(image.key)), 404, "NOT_FOUND");
    expect(await effects()).toEqual(once);
    expect((await cleanupMedia(env)).claimed).toBe(0);
    expect(await bytes(image.key)).toEqual(png);
  },
);

test.each(["lost", "offline", "reject"] as const)(
  "MEDIA-11 delete commit %s cannot physically remove a ready image",
  async (mode) => {
    const image = await asset(await upload());
    const key = uuid();
    const remove = () => call("DELETE", item(image.key), undefined, { key });
    const res = await call("DELETE", item(image.key), undefined, {
      key,
      database: faultBatch("business", mode),
    });
    if (mode === "lost") expect(res.status).toBe(204);
    else await unavailable(res);
    expect(await bytes(image.key)).toEqual(png);
    if (mode === "reject") {
      expect((await cleanupMedia(env)).claimed).toBe(0);
      expect(await bytes(image.key)).toEqual(png);
    }
    expect(await effects()).toEqual(mode === "reject" ? once : retired);
    const receipt = await remove();
    expect(receipt.status).toBe(204);
    expect(await receipt.text()).toBe("");
    expect(await effects()).toEqual(retired);
    expect(await bytes(image.key)).toEqual(png);
    expect((await cleanupMedia(env)).removed).toBe(1);
    expect(await env.MEDIA.head(image.key)).toBeNull();
    await failure(await call("DELETE", item(image.key)), 404, "NOT_FOUND");
    await failure(
      await call("DELETE", item(uuid()), undefined, { key }),
      409,
      "IDEMPOTENCY_CONFLICT",
    );
    for (const path of [item(image.key), published(image.key)])
      await failure(await call("GET", path), 404, "NOT_FOUND");
    expect(
      await query(
        "SELECT response_body,response_status FROM idempotency_records WHERE key=? AND actor_id=?",
        key,
        admin.id,
      ).raw(),
    ).toEqual([[null, 204]]);
  },
);

test.each(["held", "unavailable"])(
  "MEDIA-11 audit rollback, logical DELETE and replay with %s storage",
  async (mode) => {
    const image = await asset(await upload());
    const key = uuid();
    await withFault(
      "BEFORE INSERT ON audit_logs WHEN NEW.action='media.deleted' BEGIN SELECT RAISE(IGNORE); END",
      async () => {
        await unavailable(
          await call("DELETE", item(image.key), undefined, { key }),
        );
      },
    );
    expect(await effects()).toEqual(once);
    expect(await bytes(image.key)).toEqual(png);
    const blocked = vi.fn(async (): Promise<never> => {
      if (mode === "held") return new Promise<never>(() => {});
      throw new Error("private storage");
    });
    const bucket = intercept(env.MEDIA, {
      head: blocked,
      delete: blocked,
      get: blocked,
    });
    const remove = () =>
      call("DELETE", item(image.key), undefined, { bucket, key });
    expect((await remove()).status).toBe(204);
    expect(await bytes(image.key)).toEqual(png);
    for (const path of [item(image.key), published(image.key)])
      await failure(
        await call("GET", path, undefined, { bucket }),
        404,
        "NOT_FOUND",
      );
    await failure(
      await send("POST", collection, { name: "Retired", imageKey: image.key }),
      422,
      "VALIDATION_ERROR",
    );
    expect((await remove()).status).toBe(204);
    expect(blocked).not.toHaveBeenCalled();
    expect(await effects()).toEqual(retired);
    expect(
      await query(
        "SELECT state,absence_checks,due_at IS NOT NULL FROM media_intents WHERE object_key=?",
        image.key,
      ).raw(),
    ).toEqual([["retired", null, 1]]);
    expect(await bytes(image.key)).toEqual(png);
    expect((await cleanupMedia(env)).removed).toBe(1);
    expect(await env.MEDIA.head(image.key)).toBeNull();
    expect((await remove()).status).toBe(204);
    expect(blocked).not.toHaveBeenCalled();
    expect(await effects()).toEqual(retired);
    await query(
      "UPDATE staff_users SET role='user' WHERE id=?",
      admin.id,
    ).run();
    await failure(await remove(), 403, "FORBIDDEN");
  },
);

test("MEDIA-12 effective publication follows domain visibility across shared references, edits, stock and historical deletion", async () => {
  const image = await asset(await upload());
  const path = published(image.key);
  const headers = { Range: "bytes=0-1", "If-None-Match": "*" };
  const verify = async (visible: boolean) => {
    const res = await call("GET", path, undefined, { headers, cookie: "" });
    if (!visible) return failure(res, 404, "NOT_FOUND");
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect(res.headers.has("Accept-Ranges")).toBe(false);
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(png);
  };
  const imageKey = image.key;
  await create({ name: "Inventory only", imageKey, inventory });
  await verify(false);
  let p = await create({ ...visible, imageKey });
  await verify(true);
  for (const patch of [
    { menu: { isEnabled: false } },
    { menu: { isEnabled: true, isAvailable: false } },
    {
      menu: { isAvailable: true },
      inventory: { ...inventory, stockQuantity: 0 },
    },
    { inventory: { stockQuantity: 0.1 } },
    { inventory: { stockQuantity: 2 } },
    { inventory: { isEnabled: false, stockQuantity: 0 } },
    { inventory: { isEnabled: true } },
    { inventory: { stockQuantity: 1 } },
    { imageKey: null },
    { imageKey },
  ]) {
    p = await edit(p.id, p.version, patch);
    await verify(!!p.imageKey && publiclyVisible({ ...p, deletedAt: null }));
  }
  // Historical imports can violate the application price invariant.
  await query("UPDATE products SET sale_price=NULL WHERE id=?", p.id).run();
  await verify(false);
  const other = await create({ ...visible, imageKey });
  await verify(true);
  expect((await send("DELETE", deletion(other.id))).status).toBe(204);
  await verify(false);
});

test("MEDIA-04/12 missing, replaced or unverifiable objects fail closed", async () => {
  const image = await asset(await upload());
  await create({ ...visible, imageKey: image.key });
  await env.MEDIA.delete(image.key);
  for (const type of [null, "image/png", "image/jpeg"]) {
    if (type)
      await env.MEDIA.put(image.key, png, {
        httpMetadata: { contentType: type },
      });
    await unavailable(await call("GET", item(image.key)));
    await failure(await call("GET", published(image.key)), 404, "NOT_FOUND");
  }
});
