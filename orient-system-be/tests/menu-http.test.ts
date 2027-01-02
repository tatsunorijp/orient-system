import { expect, test } from "vitest";
import { z } from "zod";
import { createApp } from "../apps/api/src/app.ts";
import { openapi } from "../packages/contracts/openapi.ts";
import {
  maxMenuEntities,
  maxReorderBytes,
} from "../packages/catalog/values.ts";
import { api, env, origin, server } from "./harness.ts";
import {
  admin,
  failure,
  send,
  staff,
  state,
  uuid,
  query,
  collection,
  traceDatabase,
} from "./categories-fixture.ts";
import {
  menu,
  publicPath,
  orderPath,
  request,
  group,
  receipt,
  sample,
  snapshot,
  submit,
} from "./menu-fixture.ts";

test("MENU-01 roles, credentialless public access and exact paths", async () => {
  const user = await staff("user"),
    owner = await staff("owner");
  for (const { cookie } of [admin, owner, user]) {
    expect(await snapshot({ cookie })).toEqual({
      orderVersion: 1,
      categories: [],
      products: [],
    });
    const res = await submit(request(), { cookie });
    if (cookie === user.cookie) await failure(res, 403, "FORBIDDEN");
    else await receipt(res, 1);
  }
  for (const [method, path] of [
    ["GET", menu],
    ["PATCH", orderPath],
  ]) {
    await failure(
      await send(method, path, undefined, { cookie: "" }),
      401,
      "UNAUTHENTICATED",
    );
    await failure(
      await send(method, path, undefined, { from: "https://site.example.org" }),
      403,
      "CSRF_INVALID",
    );
  }
  await failure(
    await submit(request(), { key: null }),
    400,
    "IDEMPOTENCY_KEY_REQUIRED",
  );
  await failure(
    await submit(request(), { key: uuid() + "," + uuid() }),
    400,
    "INVALID_IDEMPOTENCY_KEY",
  );
  for (const path of [publicPath, menu]) {
    for (const suffix of ["?a=1", "?q=x&q=x", "?limit=25"])
      await failure(await send("GET", path + suffix), 422, "VALIDATION_ERROR");
    expect((await send("HEAD", path)).status).toBe(404);
    for (const [method, url] of [
      ["GET", path + "/"],
      ["GET", path + "/order"],
      ["POST", path],
      ["GET", path.replace("menu", "%6denu")],
      ["PATCH", path],
      ["PUT", path + "/order"],
    ])
      await failure(await send(method, url), 404, "NOT_FOUND");
  }
  const database = traceDatabase();
  const anonymous = await send("GET", publicPath, undefined, {
    cookie: "",
    from: "https://site.example.org",
    ...database,
  });
  expect(anonymous.headers.get("Access-Control-Allow-Origin")).toBe("*");
  expect(anonymous.headers.get("Access-Control-Allow-Credentials")).toBeNull();
  expect(anonymous.headers.get("Cache-Control")).toBe("no-store");
  expect(anonymous.headers.get("X-Content-Type-Options")).toBe("nosniff");
  expect(anonymous.headers.get("X-Request-Id")).toBeTruthy();
  const credentialed = await createApp().request(
    api + publicPath,
    { headers: { cookie: admin.cookie, authorization: "Bearer ignored" } },
    { ...env, DB: database.database },
  );
  expect(await credentialed.text()).toBe(await anonymous.text());
  expect(database.queries).toHaveLength(2);
  expect(database.queries.every((q) => !q.sql.includes("auth_sessions"))).toBe(
    true,
  );
  const manager = await send("GET", menu);
  expect(manager.headers.get("Access-Control-Allow-Origin")).toBe(origin);
  expect(manager.headers.get("Access-Control-Allow-Credentials")).toBe("true");
  await failure(
    await createApp().request(
      "https://other.example.org" + publicPath,
      {},
      env,
    ),
    503,
    "SERVICE_UNAVAILABLE",
  );
});

test("MENU-01 exact keyed PATCH preflight without public or descendant write access", async () => {
  for (const [path, method, allowed] of [
    [orderPath, "PATCH", true],
    [orderPath, "POST", false],
    [menu, "PATCH", false],
    [orderPath + "/", "PATCH", false],
    [orderPath + "/more", "PATCH", false],
    [menu + "/%6frder", "PATCH", false],
    [publicPath, "PATCH", false],
  ] as const) {
    const res = await createApp().request(
      api + path,
      {
        method: "OPTIONS",
        headers: {
          origin,
          "Access-Control-Request-Method": method,
          "Access-Control-Request-Headers": "content-type,idempotency-key",
        },
      },
      env,
    );
    expect(res.status).toBe(path === publicPath ? 404 : 204);
    expect(
      res.headers
        .get("Access-Control-Allow-Headers")
        ?.includes("Idempotency-Key") ?? false,
    ).toBe(allowed);
    if (allowed) {
      expect(res.headers.get("Access-Control-Allow-Methods")).toBe("PATCH");
      expect(res.headers.get("Access-Control-Allow-Credentials")).toBe("true");
    }
  }
});

test("MENU-05 structural errors precede planning and membership errors use 409", async () => {
  const { a, b, x, y, u, v, original } = await sample();
  const extra = uuid();
  await query(
    "UPDATE product_menu SET is_enabled=0 WHERE product_id=?",
    v,
  ).run();
  await query("UPDATE products SET deleted_at=100 WHERE id=?", y).run();
  const before = await state();
  for (const input of [
    {},
    null,
    { ...request(), expectedOrderVersion: "1" },
    { ...request(), expectedOrderVersion: 0 },
    { ...request(), expectedOrderVersion: 2 ** 53 },
    { ...request(), sortOrder: 1 },
    { ...request(), categories: [{ ...group(a), sortOrder: 1 }] },
    request(group(null)),
    request(group(null, u), group(b)),
    request(group(a), group(a.toUpperCase())),
    request(group(a, x), group(b, x.toUpperCase())),
    request(group(a, x, x)),
    '{"expectedOrderVersion":1,"expectedOrderVersion":1,"categories":[]}',
    String.raw`{"expectedOrderVersion":1,"categories":[{"categoryId":"${a}","productIds":[],"product\u0049ds":[]}]}`,
  ])
    await failure(await submit(input), 422, "VALIDATION_ERROR");
  await failure(await submit("{"), 400, "INVALID_JSON");
  await failure(
    await submit(request(), { type: "text/plain" }),
    415,
    "UNSUPPORTED_MEDIA_TYPE",
  );
  await failure(
    await send("PATCH", orderPath + "?x=1", request()),
    422,
    "VALIDATION_ERROR",
  );
  const tail = group(null, u);
  for (const input of [
    request(),
    original,
    request(group(a, x), tail),
    request(group(a, x), group(b)),
    request(group(a, x), group(b), group(extra), tail),
    request(group(a, u), group(b), group(null, x)),
    request(group(a), group(b, x), tail),
    request(group(a, extra), group(b), tail),
    request(group(a, x, y), group(b), tail),
    request(group(a, x), group(b), group(null, v)),
  ])
    await failure(await submit(input), 409, "CATALOG_CONFLICT");
  expect(await state()).toEqual(before);
});

function streamed(
  path: string,
  method: string,
  chunks: Uint8Array[],
  length?: string,
  broken = false,
) {
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(chunk);
      if (broken) controller.error(new Error("private input"));
      else controller.close();
    },
  });
  const req = new Request(api + path, {
    method,
    headers: {
      origin,
      cookie: admin.cookie,
      "Content-Type": "application/json",
      "Idempotency-Key": uuid(),
      ...(length === undefined ? {} : { "Content-Length": length }),
    },
  });
  // Fetch disallows constructing a GET with a body. Wrangler can still
  // deliver an empty stream over HTTPS.
  Object.defineProperty(req, "body", { value: stream });
  return createApp().request(req, undefined, env);
}
test("MENU-01/10 empty chunks, false zero length and interrupted menu streams", async () => {
  for (const path of [menu, publicPath]) {
    for (const length of [undefined, "0"]) {
      expect(
        (await streamed(path, "GET", [new Uint8Array()], length)).status,
      ).toBe(200);
      await failure(
        await streamed(
          path,
          "GET",
          [new Uint8Array(), new Uint8Array(1)],
          length,
        ),
        422,
        "VALIDATION_ERROR",
      );
    }
    await failure(
      await streamed(path, "GET", [], undefined, true),
      422,
      "VALIDATION_ERROR",
    );
  }
});
test("MENU-10 only reorder receives 128 KiB and actual streamed length wins", async () => {
  const atLimit = JSON.stringify(request()).padEnd(maxReorderBytes);
  for (const length of [undefined, "0", String(maxReorderBytes)]) {
    const bytes = new TextEncoder().encode(atLimit);
    await receipt(
      await streamed(
        orderPath,
        "PATCH",
        [bytes.slice(0, 4000), bytes.slice(4000)],
        length,
      ),
      1,
    );
    await failure(
      await streamed(orderPath, "PATCH", [bytes, new Uint8Array(1)], length),
      413,
      "FILE_TOO_LARGE",
    );
  }
  await failure(
    await streamed(orderPath, "PATCH", [], undefined, true),
    422,
    "VALIDATION_ERROR",
  );
  await failure(await submit(atLimit + " "), 413, "FILE_TOO_LARGE");
  await failure(
    await submit({
      expectedOrderVersion: 1,
      categories: Array(maxMenuEntities + 1).fill(null),
    }),
    503,
    "SERVICE_UNAVAILABLE",
  );
  for (const [method, path] of [
    ["POST", collection],
    ["POST", orderPath],
    ["PATCH", orderPath + "/"],
    ["PATCH", menu + "/%6frder"],
    ["PATCH", menu],
  ])
    await failure(
      await send(method, path, " ".repeat(8193)),
      413,
      "FILE_TOO_LARGE",
    );
  expect((await state()).records).toHaveLength(3);
});

test("MENU-11 generated 3.1 contracts match bundled Worker JSON and errors", async () => {
  const paths = openapi.paths;
  const adminGet = paths[menu].get,
    publicGet = paths[publicPath].get,
    patch = paths[orderPath].patch;
  expect(openapi.openapi).toBe("3.1.0");
  expect(Object.values(paths).flatMap((p) => Object.keys(p))).toHaveLength(22);
  expect(publicGet.security).toEqual([]);
  for (const op of [adminGet, patch]) expect(op).not.toHaveProperty("security");
  expect(patch.parameters.map((p) => p.name)).toEqual([
    "Origin",
    "Idempotency-Key",
  ]);
  expect(patch.requestBody.description).toContain("131072");
  for (const op of [
    paths[collection].post,
    paths["/api/v1/admin/products"].post,
    paths["/api/v1/admin/products/{id}"].patch,
  ]) {
    expect(op.description).toContain(String(maxMenuEntities));
    expect(op.description).toContain("422 VALIDATION_ERROR");
    expect(op.description).toContain("422 MENU_CAPACITY_EXCEEDED");
    expect(op.description).toContain("409 CATALOG_CONFLICT");
    expect(op.responses).toMatchObject({
      422: { description: "VALIDATION_ERROR or MENU_CAPACITY_EXCEEDED" },
      409: { description: expect.stringContaining("CATALOG_CONFLICT") },
    });
  }
  expect(patch.responses).toMatchObject({
    409: { description: expect.stringContaining("VERSION_CONFLICT") },
  });
  expect(JSON.stringify(publicGet.responses[200])).not.toMatch(
    /purchasePrice|inventory|imageKey|orderVersion|stockStatus|createdAt|sortOrder/,
  );
  const { change } = await sample();
  const json = "application/json";
  const schema = z.fromJSONSchema(patch.requestBody.content[json].schema);
  expect(schema.parse(change)).toEqual(change);
  expect(schema.safeParse({ ...change, id: uuid() }).success).toBe(false);
  for (const [path, op] of [
    [menu, adminGet],
    [publicPath, publicGet],
    [orderPath, patch],
  ] as const) {
    const res = await server.getWorker().fetch(api + path, {
      method: op === patch ? "PATCH" : "GET",
      headers: {
        origin,
        cookie: admin.cookie,
        "Content-Type": json,
        "Idempotency-Key": uuid(),
      },
      body: op === patch ? JSON.stringify(change) : undefined,
    });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(
      z.fromJSONSchema(op.responses[200].content[json].schema).parse(body),
    ).toEqual(body);
  }
});
