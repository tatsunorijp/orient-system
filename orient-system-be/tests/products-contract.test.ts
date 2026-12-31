import { expect, test } from "vitest";
import { z } from "zod";
import { openapi } from "../packages/contracts/openapi.ts";
import { errors } from "../packages/contracts/errors.ts";
import {
  productResponse,
  productsResponse,
} from "../packages/contracts/catalog.ts";
import { api, origin, server } from "./harness.ts";
import { admin, uuid } from "./categories-fixture.ts";
import { both, collection, item, deletion } from "./products-fixture.ts";

const list = openapi.paths[collection];
const detail = openapi.paths["/api/v1/admin/products/{id}"];
const json = "application/json";
test("PROD-18 exactly five product operations, status mapping, roles, keys and strict schemas", () => {
  const paths = Object.keys(openapi.paths).filter((p) =>
    p.includes("products"),
  );
  expect(paths).toEqual([collection, collection + "/{id}"]);
  expect(Object.keys(list)).toEqual(["get", "post"]);
  expect(Object.keys(detail)).toEqual(["get", "patch", "delete"]);
  const operations = [
    list.get,
    detail.get,
    list.post,
    detail.patch,
    detail.delete,
  ];
  expect(operations.map((o) => o.operationId)).toEqual([
    "listProducts",
    "getProduct",
    "createProduct",
    "updateProduct",
    "deleteProduct",
  ]);
  for (const op of operations) {
    const write = op !== list.get && op !== detail.get;
    expect(op.description).toMatch(
      write ? /owner or admin only/i : /owner, admin or user/i,
    );
    expect(op.parameters.find((p) => p.name === "Origin")).toMatchObject({
      required: write,
    });
    const key = op.parameters.find((p) => p.name === "Idempotency-Key");
    if (write)
      expect(key).toMatchObject({
        in: "header",
        required: true,
        schema: { format: "uuid" },
      });
    else expect(key).toBeUndefined();
    const required = [
      "CSRF_INVALID",
      "SERVICE_UNAVAILABLE",
      "UNAUTHENTICATED",
      "SESSION_EXPIRED",
      "VALIDATION_ERROR",
    ];
    if (write)
      required.push(
        "FORBIDDEN",
        "FILE_TOO_LARGE",
        "IDEMPOTENCY_KEY_REQUIRED",
        "INVALID_IDEMPOTENCY_KEY",
        "IDEMPOTENCY_CONFLICT",
        "CATALOG_CONFLICT",
      );
    if (op === list.post || op === detail.patch)
      required.push("INVALID_JSON", "UNSUPPORTED_MEDIA_TYPE");
    if (op === detail.get || op === detail.patch || op === detail.delete)
      required.push("NOT_FOUND");
    if (op === detail.patch || op === detail.delete)
      required.push("VERSION_CONFLICT");
    const actual = Object.entries(op.responses)
      .filter(([status]) => Number(status) >= 400)
      .flatMap(([status, response]) => {
        const codes = response.description.split(" or ");
        for (const code of codes)
          expect(errors[code as keyof typeof errors][0]).toBe(Number(status));
        return codes;
      });
    expect(actual.sort()).toEqual(required.sort());
  }
  expect(errors.VERSION_CONFLICT[1]).toMatch(/resource/i);
  expect(list.get.parameters.map((p) => p.name)).toEqual([
    "Origin",
    "q",
    "categoryId",
    "status",
    "offset",
    "limit",
  ]);
  expect(list.get.parameters.slice(-2).map((p) => p.schema)).toMatchObject([
    { default: "0" },
    { default: "25", enum: ["10", "25", "50"] },
  ]);
  expect(detail.delete.parameters.at(-1)).toMatchObject({
    name: "expectedVersion",
    in: "query",
    required: true,
  });
  expect(detail.delete).not.toHaveProperty("requestBody");
  expect(detail.delete.responses[204]).not.toHaveProperty("content");
  const create = list.post.requestBody.content[json].schema;
  const patch = detail.patch.requestBody.content[json].schema;
  expect(create.properties).toMatchObject({
    menu: { default: null },
    inventory: { default: null },
    imageKey: { type: "null" },
    purchasePrice: { default: null },
  });
  expect(patch).toMatchObject({
    required: ["expectedVersion"],
    minProperties: 2,
    additionalProperties: false,
  });
  for (const op of [list.post, detail.patch])
    expect(op.requestBody.description).toMatch(/imageKey.*preserve/i);
  const generated = z.fromJSONSchema(create);
  expect(
    generated.safeParse({ ...both, name: " " + "茶".repeat(100) + " " })
      .success,
  ).toBe(true);
  for (const input of [
    { ...both, id: uuid() },
    { ...both, imageKey: "unsupported" },
    { ...both, menu: { isEnabled: true, other: 1 } },
  ])
    expect(generated.safeParse(input).success).toBe(false);
  const generatedPatch = z.fromJSONSchema(patch);
  for (const change of [
    { menu: {} },
    { inventory: {} },
    { inventory: { stockQuantity: "0" } },
    { imageKey: "a" },
  ])
    expect(
      generatedPatch.safeParse({ expectedVersion: 1, ...change }).success,
    ).toBe(false);
});

test("PROD-02/18 bundled Worker success envelopes match all generated response schemas", async () => {
  const request = async (method: string, path: string, body?: object) => {
    const res = await server.getWorker().fetch(api + path, {
      method,
      headers: {
        cookie: admin.cookie,
        origin,
        "Content-Type": json,
        ...(method === "GET" ? {} : { "Idempotency-Key": uuid() }),
      },
      body: JSON.stringify(body),
    });
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect(res.headers.get("Access-Control-Allow-Origin")).toBe(origin);
    z.uuid().parse(res.headers.get("X-Request-Id"));
    return res;
  };
  const check = async (
    method: string,
    path: string,
    doc: (typeof list.post.responses)[201],
    body?: object,
  ) => {
    const res = await request(method, path, body);
    expect(res.status).toBe(method === "POST" ? 201 : 200);
    const value: unknown = await res.json();
    z.fromJSONSchema(doc.content[json].schema).parse(value);
    return value;
  };
  const first = productResponse.parse(
    await check("POST", collection, list.post.responses[201], {
      ...both,
      subtitle: "Chicken",
    }),
  );
  const path = item(first.data.id);
  expect(await check("GET", path, detail.get.responses[200])).toEqual(first);
  const page = productsResponse.parse(
    await check("GET", collection, list.get.responses[200]),
  );
  expect(page.data).toEqual([first.data]);
  const patch = { expectedVersion: 1, inventory: { stockQuantity: 0 } };
  z.fromJSONSchema(detail.patch.requestBody.content[json].schema).parse(patch);
  expect(
    await check("PATCH", path, detail.patch.responses[200], patch),
  ).toMatchObject({ data: { stockStatus: "out_of_stock", version: 2 } });
  const removed = await request("DELETE", deletion(first.data.id, 2));
  expect(removed.status).toBe(204);
  expect(await removed.text()).toBe("");
});
