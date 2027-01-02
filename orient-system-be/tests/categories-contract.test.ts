import { expect, test } from "vitest";
import { z } from "zod";
import {
  categoriesQuery,
  categoriesResponse,
  categoryResponse,
  createCategoryInput,
  deleteQuery,
  updateCategoryInput,
} from "../packages/contracts/catalog.ts";
import { errors as registry } from "../packages/contracts/errors.ts";
import { openapi } from "../packages/contracts/openapi.ts";
import { api, error, origin, server } from "./harness.ts";
import {
  admin,
  collection,
  deletion,
  item,
  seed,
  state,
  uuid,
} from "./categories-fixture.ts";

const list = openapi.paths[collection];
const detail = openapi.paths["/api/v1/admin/categories/{id}"];
const json = "application/json";
const createSchema = list.post.requestBody.content[json].schema;
const patchSchema = detail.patch.requestBody.content[json].schema;
const generatedCreate = z.fromJSONSchema(createSchema);
const generatedPatch = z.fromJSONSchema(patchSchema);
const generatedCategory = z.fromJSONSchema(
  list.post.responses[201].content[json].schema,
);

function checkHeaders(
  headers: Pick<Headers, "get">,
  document: Record<string, { schema: z.core.JSONSchema.JSONSchema }>,
) {
  for (const [name, { schema }] of Object.entries(document))
    z.fromJSONSchema(schema).parse(headers.get(name));
}

const workerRequest = (method: string, path: string, body?: unknown) =>
  server.getWorker().fetch(api + path, {
    method,
    headers: {
      cookie: admin.cookie,
      origin,
      "content-type": "application/json",
      ...(method === "GET" ? {} : { "Idempotency-Key": uuid() }),
    },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });

test("CAT-07 bundled Worker responses and wire schemas match the fifteen published operations", async () => {
  const errors: Record<string, readonly [number, string]> = registry;
  const paths = openapi.paths;
  expect(openapi.openapi).toBe("3.1.0");
  expect(openapi.security).toEqual([{ session: [] }]);
  expect(openapi.components.securitySchemes.session).toEqual({
    type: "apiKey",
    in: "cookie",
    name: "__Secure-better-auth.session_token",
  });
  expect(
    [list.get, detail.get, list.post, detail.patch, detail.delete].map(
      (op) => op.operationId,
    ),
  ).toEqual([
    "listCategories",
    "getCategory",
    "createCategory",
    "updateCategory",
    "deleteCategory",
  ]);
  expect(Object.values(paths).flatMap((p) => Object.keys(p))).toHaveLength(22);
  expect(Object.keys(list).sort()).toEqual(["get", "post"]);
  expect(Object.keys(detail).sort()).toEqual(["delete", "get", "patch"]);
  for (const op of [
    list.get,
    detail.get,
    list.post,
    detail.patch,
    detail.delete,
  ]) {
    const keyed = op !== list.get && op !== detail.get;
    expect(op).not.toHaveProperty("security");
    expect(op.description).toMatch(
      keyed ? /owner or admin only/i : /owner, admin or user/i,
    );
    expect(op.parameters.find((p) => p.name === "Origin")).toMatchObject({
      in: "header",
      required: keyed,
    });
    const header = op.parameters.find((p) => p.name === "Idempotency-Key");
    if (keyed) {
      expect(header).toMatchObject({
        in: "header",
        required: true,
        schema: { format: "uuid" },
      });
      expect(op.responses).toMatchObject({
        400: {
          description: expect.stringContaining("INVALID_IDEMPOTENCY_KEY"),
        },
        403: { description: expect.stringContaining("FORBIDDEN") },
        409: { description: expect.stringContaining("IDEMPOTENCY_CONFLICT") },
      });
    } else expect(header).toBeUndefined();
    const common = [
      "CSRF_INVALID",
      "UNAUTHENTICATED",
      "SESSION_EXPIRED",
      "SERVICE_UNAVAILABLE",
      "VALIDATION_ERROR",
    ];
    const write = [
      "FORBIDDEN",
      "FILE_TOO_LARGE",
      "IDEMPOTENCY_KEY_REQUIRED",
      "INVALID_IDEMPOTENCY_KEY",
      "IDEMPOTENCY_CONFLICT",
      "CATALOG_CONFLICT",
    ];
    const bodyErrors = [
      "CATEGORY_NAME_CONFLICT",
      "INVALID_JSON",
      "UNSUPPORTED_MEDIA_TYPE",
    ];
    const expected = [
      ...common,
      ...(keyed ? write : []),
      ...(op === list.post ? ["MENU_CAPACITY_EXCEEDED"] : []),
      ...(op === list.post || op === detail.patch ? bodyErrors : []),
      ...(op === detail.get || op === detail.patch || op === detail.delete
        ? ["NOT_FOUND"]
        : []),
      ...(op === detail.patch || op === detail.delete
        ? ["VERSION_CONFLICT"]
        : []),
    ];
    const actual = Object.entries(op.responses)
      .filter(([status]) => Number(status) >= 400)
      .flatMap(([status, response]) => {
        const codes = response.description.split(" or ");
        for (const code of codes)
          expect(errors[code]?.[0]).toBe(Number(status));
        return codes;
      });
    expect(actual.sort()).toEqual(expected.sort());
    for (const response of Object.values(op.responses)) {
      for (const name of [
        "X-Request-Id",
        "Cache-Control",
        "X-Content-Type-Options",
        "Content-Security-Policy",
        "Referrer-Policy",
        "Permissions-Policy",
      ])
        expect(response.headers).toHaveProperty([name, "required"], true);
    }
  }
  expect(list.get.parameters.slice(1).map((p) => p.schema)).toMatchObject([
    { type: "string" },
    { type: "string", default: "0" },
    { type: "string", enum: ["10", "25", "50"], default: "25" },
  ]);
  expect(detail.delete.parameters.at(-1)).toMatchObject({
    name: "expectedVersion",
    required: true,
    schema: { type: "string" },
  });
  expect(detail.delete).not.toHaveProperty("requestBody");
  expect(detail.delete.responses[204]).not.toHaveProperty("content");
  for (const op of [detail.get, detail.patch, detail.delete]) {
    expect(op.parameters.find((p) => p.name === "id")).toMatchObject({
      in: "path",
      required: true,
      schema: { format: "uuid" },
    });
  }
  for (const op of [list.post, detail.patch])
    expect(op.requestBody.required).toBe(true);
  for (const op of [list.post, detail.get, detail.patch])
    expect(op.parameters.filter((p) => p.in === "query")).toEqual([]);
});

test("CAT-07 Worker status, security headers and response bodies match each success schema", async () => {
  const create = { name: "\t" + "a".repeat(100) + " " };
  const patch = { expectedVersion: 1, description: "  New  " };
  for (const [operation, body] of [
    [list.post, create],
    [detail.patch, patch],
  ] as const) {
    const schema = z.fromJSONSchema(
      operation.requestBody.content["application/json"].schema,
    );
    expect(schema.safeParse(body).success).toBe(true);
    expect(schema.safeParse({ ...body, id: uuid() }).success).toBe(false);
  }
  const checked = async (
    method: string,
    path: string,
    body: unknown,
    status: number,
    doc: (typeof list.post.responses)[201],
  ) => {
    const res = await workerRequest(method, path, body);
    expect(res.status).toBe(status);
    checkHeaders(res.headers, doc.headers);
    return z
      .fromJSONSchema(doc.content["application/json"].schema)
      .parse(await res.json());
  };
  const { data } = categoryResponse.parse(
    await checked("POST", collection, create, 201, list.post.responses[201]),
  );
  await checked(
    "GET",
    item(data.id),
    undefined,
    200,
    detail.get.responses[200],
  );
  await checked(
    "GET",
    collection + "?limit=10",
    undefined,
    200,
    list.get.responses[200],
  );
  await checked(
    "PATCH",
    item(data.id),
    patch,
    200,
    detail.patch.responses[200],
  );
  const removed = await workerRequest("DELETE", deletion(data.id, 2));
  expect(removed.status).toBe(204);
  checkHeaders(removed.headers, detail.delete.responses[204].headers);
  expect(removed.headers.has("content-type")).toBe(false);
  expect(await removed.text()).toBe("");
});

test.each([
  "Café",
  "Cafe\u0301",
  "Porções",
  "Sushi",
  "寿司",
  "茶",
  "مرحبا",
  "🍣  茶",
  "𠮷野家",
  "\t  Café  \r\n",
  "A  B",
  "A\u00a0B",
  "a".repeat(100),
  "🍣".repeat(50),
  "a".repeat(101),
  "🍣".repeat(50) + "x",
  "",
  "  ",
  "\u0301\u0300",
  "a\u0000b",
  "a\tb",
  "a\nb",
  "a\u007fb",
  "a\u009fb",
  "a\u2028b",
  "a\u2029b",
])(
  "CAT-07 category name validation across raw input, schemas and bundled Worker (%#)",
  async (name) => {
    const input = { name };
    const runtime = createCategoryInput.safeParse(input);
    const markOnly = name === "\u0301\u0300";
    const patch = { ...input, expectedVersion: 1 };
    expect(updateCategoryInput.safeParse(patch).success).toBe(runtime.success);
    // A schema cannot require a nonempty key after Unicode normalization.
    expect(generatedCreate.safeParse(input).success).toBe(
      runtime.success || markOnly,
    );
    expect(generatedPatch.safeParse(patch).success).toBe(
      runtime.success || markOnly,
    );
    const { pattern } = z
      .object({ pattern: z.string() })
      .parse(createSchema.properties!.name);
    // Unicode-mode quantifiers count code points, not UTF-16 code units.
    const pointsOverflow =
      name.trim().length > 100 && Array.from(name.trim()).length <= 100;
    expect(new RegExp(pattern, "u").test(name)).toBe(
      runtime.success || markOnly || pointsOverflow,
    );
    const res = await workerRequest("POST", collection, input);
    expect(res.status).toBe(runtime.success ? 201 : 422);
    const body = await res.json();
    if (!runtime.success) {
      const documented = Object.entries(list.post.responses).find(
        ([status]) => status === "422",
      )![1];
      checkHeaders(res.headers, documented.headers);
      expect(
        z.fromJSONSchema(documented.content[json].schema).parse(body),
      ).toMatchObject({
        error: {
          code: "VALIDATION_ERROR",
          requestId: res.headers.get("X-Request-Id"),
        },
      });
      return;
    }
    const { data } = categoryResponse.parse(body);
    expect(generatedCategory.parse(body)).toEqual(body);
    expect(data).toMatchObject({
      ...runtime.data,
      description: null,
      version: 1,
    });
    const page = await workerRequest("GET", collection);
    const result = await page.json();
    expect(
      z
        .fromJSONSchema(list.get.responses[200].content[json].schema)
        .parse(result),
    ).toEqual(categoriesResponse.parse(result));
    expect(categoriesResponse.parse(result).data).toEqual([data]);
  },
);

test("CAT-07 unpaired surrogates pass structural schemas but fail before category writes", async () => {
  const id = await seed();
  const before = await state();
  const create = { name: "Tea\uD800" };
  const patch = { expectedVersion: 1, description: "Hot\uDC00" };
  expect(generatedCreate.safeParse(create).success).toBe(true);
  expect(generatedPatch.safeParse(patch).success).toBe(true);
  await error(
    await workerRequest("POST", collection, create),
    422,
    "VALIDATION_ERROR",
  );
  await error(
    await workerRequest("PATCH", item(id), patch),
    422,
    "VALIDATION_ERROR",
  );
  expect(await state()).toEqual(before);
});

test("CAT-07 nullable descriptions, raw length limits, partial updates and version types", async () => {
  expect(createSchema).toMatchObject({
    additionalProperties: false,
    required: ["name"],
    properties: { description: { default: null } },
  });
  expect(patchSchema).toMatchObject({
    additionalProperties: false,
    required: ["expectedVersion"],
    minProperties: 2,
  });
  expect(patchSchema.properties!.description).not.toHaveProperty("default");
  const created = { name: "Tea", description: null };
  expect(generatedCreate.parse(created)).toEqual(
    createCategoryInput.parse(created),
  );
  const res = await workerRequest("POST", collection, created);
  expect(res.status).toBe(201);
  let { data } = categoryResponse.parse(
    generatedCategory.parse(await res.json()),
  );
  const path = item(data.id);
  for (const fields of [
    { description: "  Black\nTea  " },
    { name: "Porções" },
    { description: " " },
    { description: " " + "a".repeat(1000) + "\t" },
    { description: "x".repeat(1001) },
    { description: "🍣".repeat(500) },
    { description: "🍣".repeat(501) },
    { description: null },
    {},
    { name: "New", unknown: true },
    { name: null },
    { description: 1 },
    ...[0, -1, 1.5, "1", null, Number.MAX_SAFE_INTEGER + 1].map(
      (expectedVersion) => ({ expectedVersion, name: "New" }),
    ),
  ]) {
    const input = { expectedVersion: data.version, ...fields };
    const runtime = updateCategoryInput.safeParse(input);
    expect(
      generatedPatch.safeParse(input).success,
      JSON.stringify(fields),
    ).toBe(runtime.success);
    const response = await workerRequest("PATCH", path, input);
    expect(response.status).toBe(runtime.success ? 200 : 422);
    if (!runtime.success) continue;
    const next = categoryResponse.parse(
      generatedCategory.parse(await response.json()),
    ).data;
    expect(next.name).toBe(runtime.data.name ?? data.name);
    expect(next.description).toBe(
      runtime.data.description === undefined
        ? data.description
        : runtime.data.description,
    );
    data = next;
  }
});

test("CAT-07 query schemas use wire strings before defaults, transforms and server-only checks", async () => {
  const id = await seed("Café");
  const [, q, offset, limit] = list.get.parameters;
  const version = detail.delete.parameters.at(-1)!;
  expect([q.name, offset.name, limit.name, version.name]).toEqual([
    "q",
    "offset",
    "limit",
    "expectedVersion",
  ]);
  for (const [field, values] of [
    [q, [" Café ", "茶", " ", "\u0301", "a".repeat(1000), "a".repeat(1001)]],
    [
      offset,
      [
        "0",
        "01",
        "1.2",
        "1e2",
        "-1",
        " 1",
        "9007199254740991",
        "9007199254740992",
      ],
    ],
    [limit, ["10", "25", "50", "05", "20", "", "10.0"]],
    [
      version,
      [
        "0",
        "01",
        "1.0",
        "-1",
        "1e0",
        "2",
        "9007199254740991",
        "9007199254740992",
      ],
    ],
  ] as const) {
    const remove = field.name === "expectedVersion";
    const schema = z.fromJSONSchema(field.schema);
    expect(schema.safeParse(1).success).toBe(false);
    for (const value of values) {
      const params = { [field.name]: value };
      const runtime = (remove ? deleteQuery : categoriesQuery).safeParse(
        params,
      );
      const serverOnly = value === "\u0301" || value === "9007199254740992";
      expect(schema.safeParse(value).success, value).toBe(
        runtime.success || serverOnly,
      );
      const url =
        (remove ? item(id) : collection) + "?" + new URLSearchParams(params);
      const res = await workerRequest(remove ? "DELETE" : "GET", url);
      // Valid DELETE inputs here are deliberately stale.
      expect(res.status, value).toBe(
        runtime.success ? (remove ? 409 : 200) : 422,
      );
      if (!runtime.success)
        expect(await res.json()).toMatchObject({
          error: { code: "VALIDATION_ERROR" },
        });
    }
  }
});

test("CAT-04/07 duplicate fields are rejected from original wire text even when JSON.parse would accept the last value", async () => {
  const id = await seed();
  const before = await state();
  for (const [method, path, raw, schema, runtime] of [
    [
      "POST",
      collection,
      String.raw`{"name":"one","n\u0061me":"two"}`,
      generatedCreate,
      createCategoryInput,
    ],
    [
      "POST",
      collection,
      String.raw`{"name":"tea","description":null,"description":"cup"}`,
      generatedCreate,
      createCategoryInput,
    ],
    [
      "PATCH",
      item(id),
      String.raw`{"name":"tea","expectedVersion":2,"expected\u0056ersion":1}`,
      generatedPatch,
      updateCategoryInput,
    ],
  ] as const) {
    expect(schema.safeParse(JSON.parse(raw)).success).toBe(true);
    expect(runtime.safeParse(JSON.parse(raw)).success).toBe(true);
    const res = await workerRequest(method, path, raw);
    expect(res.status).toBe(422);
    expect(await res.json()).toMatchObject({
      error: { code: "VALIDATION_ERROR" },
    });
  }
  for (const path of [
    collection + "?q=x&%71=y",
    collection + "?limit=10&limit=25",
    collection + "?unknown=x",
    deletion(id) + "&expectedVersion=1",
  ]) {
    const res = await workerRequest(
      path.startsWith(item(id)) ? "DELETE" : "GET",
      path,
    );
    expect(res.status).toBe(422);
  }
  expect(await state()).toEqual(before);
  const literal = {
    name: 'Tea: "name": "green"',
    description: '"name": "leaf"',
  };
  expect((await workerRequest("POST", collection, literal)).status).toBe(201);
});
