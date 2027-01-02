import {
  mediaUploadResponse,
  productResponse,
} from "../packages/contracts/catalog.ts";
import { crc32 } from "node:zlib";
import { z } from "zod";
import { openapi } from "../packages/contracts/openapi.ts";
import {
  maxMediaBytes,
  maxMultipartBytes,
} from "../packages/catalog/values.ts";
import { cleanupMedia } from "../apps/api/src/modules/catalog/index.ts";
import { createApp } from "../apps/api/src/app.ts";
import type { Bindings } from "../apps/api/src/env.ts";
import { expect, test } from "vitest";
import { env, api, origin, server, cookieFor, migrate } from "./harness.ts";
import {
  admin,
  uuid,
  failure,
  query,
  staff,
  send,
} from "./categories-fixture.ts";
import {
  png,
  progressive,
  transparentPng,
  transparentWebp,
  losslessAlpha,
  jpeg,
  webp,
  media,
  form,
  asset,
  call,
  item,
  published,
  intent,
  upload,
  effects,
  once,
  retired,
  none,
  withPut,
  unavailable,
} from "./media-fixture.ts";
import { collection } from "./products-fixture.ts";
import { createHash } from "node:crypto";

test.each([
  ["image/png", png],
  ["image/jpeg", jpeg],
  ["image/webp", webp],
  [
    "image/webp",
    Uint8Array.from(
      Buffer.from("UklGRhwAAABXRUJQVlA4TA8AAAAvAUAAAAcQ0f/+ByKi/wEA", "base64"),
    ),
  ],
  ["image/jpeg", progressive],
  ["image/png", transparentPng],
  ["image/webp", transparentWebp],
  ["image/webp", losslessAlpha],
] as const)(
  "MEDIA-04 #%# %s real checksum, exact bytes and private stream",
  async (type, file) => {
    const key = uuid();
    const data = await asset(
      await call("POST", media, form(file, type), { key }),
    );
    const hash = createHash("sha256").update(file).digest("hex");
    expect(data).toEqual({
      key: expect.stringMatching(/^[a-f0-9-]{36}$/),
      url: api + published(data.key),
      contentType: type,
      sizeBytes: file.length,
    });
    expect(await intent(key)).toMatchObject({
      state: "ready",
      sha256: hash,
      object_key: data.key,
      due_at: null,
    });
    expect(
      await query("SELECT * FROM media_assets WHERE key=?", data.key).first(),
    ).toEqual({
      key: data.key,
      content_type: type,
      size_bytes: file.length,
      created_by_user_id: admin.id,
      created_at: expect.any(Number),
    });
    const bytes = await env.MEDIA.get(data.key);
    expect(new Uint8Array(await bytes!.arrayBuffer())).toEqual(file);
    const res = await call("GET", item(data.key));
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toBe(type);
    expect(res.headers.get("Content-Length")).toBe(String(file.length));
    expect(res.headers.get("ETag")).toBe(bytes!.httpEtag);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect(res.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(res.headers.get("X-Request-Id")).toBeTruthy();
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(file);
    await failure(await call("GET", published(data.key)), 404, "NOT_FOUND");
  },
);
test("MEDIA-01 bundled Worker uploads, attaches, publishes and streams without credentials", async () => {
  const worker = server.getWorker();
  const headers = { cookie: admin.cookie, origin, "Idempotency-Key": uuid() };
  const request = new Request(api + media, {
    method: "POST",
    body: form(),
    headers,
  });
  const result = await worker.fetch(request.url, {
    method: "POST",
    headers: Object.fromEntries(request.headers),
    body: new Uint8Array(await request.arrayBuffer()),
  });
  const response = await result.text();
  expect(result.status, response).toBe(201);
  const { data } = mediaUploadResponse.parse(JSON.parse(response));
  const preview = await worker.fetch(api + item(data.key), {
    headers: { cookie: admin.cookie, origin },
  });
  expect(preview.status).toBe(200);
  expect(new Uint8Array(await preview.arrayBuffer())).toEqual(png);
  const write = async (method: string, path: string, body?: object) =>
    worker.fetch(api + path, {
      method,
      headers: {
        ...headers,
        "Idempotency-Key": uuid(),
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
    });
  const product = await write("POST", collection, {
    name: "Tea",
    salePrice: 0,
    menu: { isEnabled: true },
    imageKey: data.key,
  });
  expect(product.status).toBe(201);
  const { data: p } = productResponse.parse(await product.json());
  expect(p.imageUrl).toBe(data.url);
  const res = await worker.fetch(data.url);
  expect(res.status).toBe(200);
  expect(new Uint8Array(await res.arrayBuffer())).toEqual(png);
  const cleared = await write("PATCH", collection + "/" + p.id, {
    imageKey: null,
    expectedVersion: p.version,
  });
  expect(cleared.status).toBe(200);
  expect(productResponse.parse(await cleared.json()).data.imageUrl).toBeNull();
  const deleted = await write("DELETE", item(data.key));
  expect(deleted.status).toBe(204);
  expect(await env.MEDIA.head(data.key)).not.toBeNull();
  expect(
    (
      await worker.fetch(api + item(data.key), {
        headers: { cookie: admin.cookie, origin },
      })
    ).status,
  ).toBe(404);
  expect((await cleanupMedia(env)).removed).toBe(1);
  expect(await env.MEDIA.head(data.key)).toBeNull();
});

test("MEDIA-01 exact routes, roles, origin, idempotency and key preflights", async () => {
  const owner = await staff("owner");
  const user = await staff("user");
  const image = await asset(await upload(uuid(), { cookie: owner.cookie }));
  const path = item(image.key);
  for (const { cookie } of [owner, user, admin]) {
    const res = await call("GET", path, undefined, { cookie });
    expect(res.status).toBe(200);
    expect(res.headers.get("Access-Control-Allow-Origin")).toBe(origin);
    expect(res.headers.get("Access-Control-Allow-Credentials")).toBe("true");
    await res.body!.cancel();
  }
  await failure(
    await call("GET", path, undefined, { cookie: "" }),
    401,
    "UNAUTHENTICATED",
  );
  for (const [method, url] of [
    ["POST", media],
    ["DELETE", path],
  ]) {
    const write = (options: Parameters<typeof call>[3]) =>
      call(method, url, undefined, options);
    await failure(await write({ cookie: "" }), 401, "UNAUTHENTICATED");
    await failure(
      await write({ cookie: user.cookie, key: null }),
      403,
      "FORBIDDEN",
    );
    await failure(
      await write({ from: "https://other.invalid" }),
      403,
      "CSRF_INVALID",
    );
    await failure(await write({ key: null }), 400, "IDEMPOTENCY_KEY_REQUIRED");
    await failure(
      await write({ key: uuid() + "," + uuid() }),
      400,
      "INVALID_IDEMPOTENCY_KEY",
    );
  }
  for (const [method, url, expected] of [
    ["POST", media, true],
    ["DELETE", path, true],
    ["GET", path, false],
    ["PUT", path, false],
    ["PATCH", path, false],
    ["DELETE", media, false],
    ["POST", path, false],
    ["DELETE", item("a%2Fb"), false],
    ["DELETE", path + "/other", false],
  ] as const) {
    const res = await call("OPTIONS", url, undefined, {
      headers: {
        "Access-Control-Request-Method": method,
        "Access-Control-Request-Headers": "idempotency-key",
      },
    });
    expect(res.status).toBe(204);
    expect(
      res.headers
        .get("Access-Control-Allow-Headers")
        ?.includes("Idempotency-Key"),
    ).toBe(expected);
    if (expected)
      expect(res.headers.get("Access-Control-Allow-Methods")).toBe(method);
  }
  for (const [method, url] of [
    ["PUT", path],
    ["POST", path],
    ["DELETE", media],
    ["GET", media],
    ["GET", path + "/more"],
    ["POST", published(image.key)],
    ["DELETE", published(image.key)],
    ["GET", "/api/v1/public/media"],
  ])
    await failure(await call(method, url), 404, "NOT_FOUND");
  for (const url of [published(image.key), path]) {
    expect((await call("HEAD", url)).status).toBe(404);
    await failure(
      await call("GET", url + "?unexpected=1"),
      422,
      "VALIDATION_ERROR",
    );
  }
  for (const key of [
    "a%2Fb",
    "a%5Cb",
    "%2e%2e%2fsecret",
    "x".repeat(1025),
    "x%00",
    "%61",
    "a:b",
  ]) {
    await failure(await call("GET", published(key)), 422, "VALIDATION_ERROR");
    await failure(await call("DELETE", item(key)), 422, "VALIDATION_ERROR");
  }
  await failure(await call("DELETE", path, "body"), 422, "VALIDATION_ERROR");
  await failure(
    await call("POST", media + "?key=hello", form()),
    422,
    "VALIDATION_ERROR",
  );
  expect(
    (await call("DELETE", path, undefined, { cookie: owner.cookie })).status,
  ).toBe(204);
});

function mediaDelete(
  path: string,
  key: string,
  body?: ReadableStream<Uint8Array>,
  length?: string,
) {
  const request = new Request(api + path, {
    method: "DELETE",
    headers: {
      cookie: admin.cookie,
      origin,
      "Idempotency-Key": key,
      ...(length !== undefined && { "Content-Length": length }),
    },
    body,
    duplex: "half",
  } as RequestInit);
  return createApp().request(request, undefined, env);
}

test("MEDIA-01 bodyless DELETE and replay accept null streams, EOF and empty chunks with or without a length", async () => {
  const image = await asset(await upload());
  const path = item(image.key);
  const key = uuid();
  for (const length of ["0", undefined]) {
    for (const chunks of [0, 2]) {
      const body = new ReadableStream<Uint8Array>({
        start(controller) {
          for (let i = 0; i < chunks; i++) controller.enqueue(new Uint8Array());
          controller.close();
        },
      });
      const result = await mediaDelete(path, key, body, length);
      expect(result.status).toBe(204);
      expect(await result.text()).toBe("");
      expect(body.locked).toBe(false);
    }
    expect((await mediaDelete(path, key, undefined, length)).status).toBe(204);
  }
  expect(await effects()).toEqual(retired);
  await failure(await call("GET", path), 404, "NOT_FOUND");
});

test("MEDIA-01 rejects nonempty, interrupted or oversized DELETE streams before retirement or replay", async () => {
  const image = await asset(await upload());
  const path = item(image.key);
  const key = uuid();
  for (const [length, size, status] of [
    [undefined, 1, 422],
    ["0", 1, 422],
    ["1", 1, 422],
    [undefined, 8192, 422],
    [undefined, 8193, 413],
    ["0", 8193, 413],
    ["8193", 0, 413],
  ] as const) {
    let cancelled = false;
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new Uint8Array());
        controller.enqueue(new Uint8Array(size));
        // No EOF. A rejected stream must not be drained.
      },
      cancel() {
        cancelled = true;
      },
    });
    await failure(
      await mediaDelete(path, key, body, length),
      status,
      status === 413 ? "FILE_TOO_LARGE" : "VALIDATION_ERROR",
    );
    expect(cancelled).toBe(true);
    expect(body.locked).toBe(false);
  }
  const interrupted = new ReadableStream<Uint8Array>({
    pull(controller) {
      controller.error(new Error("interrupted"));
    },
  });
  await failure(
    await mediaDelete(path, key, interrupted),
    422,
    "VALIDATION_ERROR",
  );
  expect(interrupted.locked).toBe(false);
  let cancelled = false;
  const unread = new ReadableStream<Uint8Array>({
    cancel() {
      cancelled = true;
    },
  });
  await failure(
    await mediaDelete(path + "?unexpected=1", key, unread),
    422,
    "VALIDATION_ERROR",
  );
  expect(cancelled).toBe(true);
  expect(await effects()).toEqual(once);
  expect((await mediaDelete(path, key)).status).toBe(204);
  await failure(
    await call("DELETE", path, "x", { key }),
    422,
    "VALIDATION_ERROR",
  );
  expect(await effects()).toEqual(retired);
});

test("MEDIA-01 private and public reads also require an empty stream", async () => {
  const image = await asset(await upload());
  for (const path of [item(image.key), published(image.key)]) {
    const read = (size: number) => {
      const request = new Request(api + path, {
        headers: { cookie: admin.cookie, origin, "Content-Length": "0" },
      });
      // Node's Request constructor forbids GET bodies. Model a runtime that
      // supplies a stream without changing the actual HTTP method.
      Object.defineProperty(request, "body", {
        value: new ReadableStream({
          start(controller) {
            controller.enqueue(new Uint8Array(size));
            controller.close();
          },
        }),
      });
      return createApp().request(request, undefined, env);
    };
    await failure(await read(1), 422, "VALIDATION_ERROR");
    const empty = await read(0);
    if (path === item(image.key))
      expect(new Uint8Array(await empty.arrayBuffer())).toEqual(png);
    else await failure(empty, 404, "NOT_FOUND");
  }
});

test("MEDIA-01/05 session expiry, revocation and changed role deny access and replay", async () => {
  const key = uuid();
  const image = await asset(await upload(key));
  const revoke =
    " WHERE user_id=(SELECT auth_subject FROM staff_users WHERE id=?)";
  await query(
    "UPDATE auth_sessions SET created_at=1,expires_at=604800001" + revoke,
    admin.id,
  ).run();
  await failure(await upload(key), 401, "SESSION_EXPIRED");
  const cookie = await cookieFor(admin.email);
  expect(await asset(await upload(key, { cookie }))).toEqual(image);
  await query("UPDATE staff_users SET role='user' WHERE id=?", admin.id).run();
  await failure(await upload(key, { cookie }), 403, "FORBIDDEN");
  await query("DELETE FROM auth_sessions" + revoke, admin.id).run();
  await failure(
    await call("GET", item(image.key), undefined, { cookie }),
    401,
    "UNAUTHENTICATED",
  );
});

test("MEDIA-07 changing permission during R2 creation fences finalization", async () => {
  const key = uuid();
  const bucket = withPut(async (...args) => {
    const result = await env.MEDIA.put(...args);
    await query(
      "UPDATE staff_users SET role='user' WHERE id=?",
      admin.id,
    ).run();
    return result;
  });
  await failure(await upload(key, { bucket }), 403, "FORBIDDEN");
  expect((await intent(key))?.state).toBe("pending");
  expect(await effects()).toEqual(none);
});

test("MEDIA-02 strict part structure and container type fail before any reservation", async () => {
  const count = async () =>
    query(
      "SELECT COUNT(*) FROM media_intents WHERE actor_id=?",
      admin.id,
    ).raw();
  const bad = async (body: BodyInit, type?: string) =>
    failure(
      await call("POST", media, body, {
        headers: type ? { "Content-Type": type } : {},
      }),
      422,
      "VALIDATION_ERROR",
    );
  await failure(await call("POST", media, "{}"), 415, "UNSUPPORTED_MEDIA_TYPE");
  for (const type of [
    "multipart/form-data",
    "multipart/form-data;boundary=",
    "multipart/form-data;boundary=x;boundary=y",
    "multipart/form-data; boundary=" + "a".repeat(71),
    'multipart/form-data; boundary="a "',
  ])
    await bad("bad", type);
  const validType = "multipart/form-data; boundary=example";
  for (const raw of [
    "bad",
    "--example\r\ninvalid",
    "--example\r\ninvalid\r\n\r\nwrong",
    '--example\r\nContent-Disposition: form-data; name="file"; filename="x"\r\nContent-Type: image/png\r\n\r\ndata\r\n--example--extra',
  ])
    await bad(raw, validType);
  for (const name of ["file", "unknown", "key"]) {
    const extra = form();
    extra.append(name, new Blob([png], { type: "image/png" }), "another");
    await bad(extra);
    const single = new FormData();
    single.append(name, "scalar");
    await bad(single);
  }
  await bad(new FormData());
  await bad(form(png, "image/png", "a".repeat(8200)));
  await bad(form(png, "image/svg+xml"));
  await bad(form(png, "image/jpeg"));
  for (const file of [
    new Uint8Array(),
    png.slice(0, 8),
    png.slice(0, -1),
    jpeg.slice(0, -2),
    webp.slice(0, 16),
    ...["<svg/>", "GIF89a", "<html>", "MZ"].map((s) =>
      new TextEncoder().encode(s),
    ),
  ])
    await bad(form(file));
  expect(await count()).toEqual([[0]]);
  expect(await effects()).toEqual(none);
});

// A real PNG with a correctly sized ancillary text chunk and CRC.
function paddedPng(n: number) {
  const bytes = new Uint8Array(n);
  const chunk = n - png.length - 12;
  const offset = png.length - 12;
  bytes.set(png.subarray(0, offset));
  const view = new DataView(bytes.buffer);
  view.setUint32(offset, chunk);
  bytes.set(new TextEncoder().encode("tEXtNote\0"), offset + 4);
  bytes.fill(65, offset + 13, n - 16);
  view.setUint32(n - 16, crc32(bytes.subarray(offset + 4, n - 16)));
  bytes.set(png.subarray(offset), n - 12);
  return bytes;
}

test("MEDIA-03 inclusive file limit, total envelope, false and absent lengths, cancellation and JSON cap", async () => {
  await failure(
    await call("POST", media, form(paddedPng(maxMediaBytes + 1))),
    413,
    "FILE_TOO_LARGE",
  );
  const type = "multipart/form-data; boundary=abc";
  for (const length of [undefined, "12", String(maxMultipartBytes + 1)]) {
    let canceled = false;
    const stream = new ReadableStream({
      start(controller) {
        controller.enqueue(new Uint8Array(maxMultipartBytes));
        controller.enqueue(new Uint8Array([1]));
      },
      cancel() {
        canceled = true;
      },
    });
    const request = new Request(api + media, {
      method: "POST",
      headers: {
        cookie: admin.cookie,
        origin,
        "Content-Type": type,
        "Idempotency-Key": uuid(),
        ...(length ? { "Content-Length": length } : {}),
      },
      body: stream,
      duplex: "half",
    } as RequestInit);
    await failure(
      await createApp().request(request, undefined, env),
      413,
      "FILE_TOO_LARGE",
    );
    expect(canceled).toBe(true);
  }
  const broken = new ReadableStream({
    start(c) {
      c.error(new Error("private stream failure"));
    },
  });
  const req = new Request(api + media, {
    method: "POST",
    headers: {
      cookie: admin.cookie,
      origin,
      "Content-Type": type,
      "Idempotency-Key": uuid(),
    },
    body: broken,
    duplex: "half",
  } as RequestInit);
  await failure(
    await createApp().request(req, undefined, env),
    422,
    "VALIDATION_ERROR",
  );
  await failure(
    await send("POST", collection, " ".repeat(8193)),
    413,
    "FILE_TOO_LARGE",
  );
  expect(await effects()).toEqual(none);
  expect(
    await query(
      "SELECT count(*) FROM media_intents WHERE actor_id=?",
      admin.id,
    ).raw(),
  ).toEqual([[0]]);
  const file = paddedPng(maxMediaBytes);
  const result = await asset(await call("POST", media, form(file)));
  expect(result.sizeBytes).toBe(maxMediaBytes);
  const stored = await env.MEDIA.get(result.key);
  expect(stored?.size).toBe(maxMediaBytes);
  expect(Buffer.from(await stored!.arrayBuffer()).equals(file)).toBe(true);
});

test("MEDIA-15 separate Worker, database, credentials and bucket", async () => {
  const other = server.getWorker<Bindings>("other");
  const local = await other.getEnv();
  await migrate(local.DB);
  const image = await asset(await upload());
  expect(await local.MEDIA.head(image.key)).toBeNull();
  await local.MEDIA.put(image.key, "foreign");
  expect(await local.DB.prepare("SELECT * FROM media_intents").raw()).toEqual(
    [],
  );
  expect(
    (
      await other.fetch(local.API_ORIGIN + item(image.key), {
        headers: { cookie: admin.cookie, origin },
      })
    ).status,
  ).toBe(401);
  expect(
    (await other.fetch(local.API_ORIGIN + published(image.key))).status,
  ).toBe(404);
  expect((await call("DELETE", item(image.key))).status).toBe(204);
  expect(await (await local.MEDIA.get(image.key))!.text()).toBe("foreign");
  await local.MEDIA.put("other-only", "foreign");
  await failure(
    await send("POST", collection, { name: "Tea", imageKey: "other-only" }),
    422,
    "VALIDATION_ERROR",
  );
});

test("MEDIA-16 four operations, binary formats, strict DTO, key and access contracts", async () => {
  const paths = openapi.paths;
  const post = paths[media].post;
  const adminPath = paths["/api/v1/admin/media/{key}"];
  const pub = paths["/api/v1/public/media/{key}"].get;
  expect(
    Object.entries(paths)
      .filter(([path]) => path.includes("/media"))
      .flatMap(([, path]) => Object.values(path).map((op) => op.operationId))
      .sort(),
  ).toEqual(["deleteMedia", "getAdminMedia", "getPublicMedia", "uploadMedia"]);
  expect(pub.security).toEqual([]);
  for (const op of [adminPath.get, pub]) {
    expect(op.parameters.map((p) => p.name)).not.toContain("Idempotency-Key");
    expect(Object.keys(op.responses[200].content)).toEqual([
      "image/jpeg",
      "image/png",
      "image/webp",
    ]);
    expect(op.responses[200].headers["Cache-Control"].schema.const).toBe(
      "no-store",
    );
  }
  for (const op of [post, adminPath.delete]) {
    expect(op.parameters.map((p) => p.name)).toContain("Idempotency-Key");
    expect(op.description).toMatch(/owner or admin/i);
  }
  for (const term of [
    "4096",
    "12000000",
    "Static JPEG, PNG or WebP",
    "animation",
    "exact bytes",
  ])
    expect(post.requestBody.description).toContain(term);
  expect(adminPath.delete.responses[204].description).toContain(
    "Neither DELETE nor authorized replay accesses R2",
  );
  expect(adminPath.delete.responses[204]).not.toHaveProperty("content");
  expect(JSON.stringify(adminPath.delete.responses)).toContain("MEDIA_IN_USE");
  expect(Object.keys(post.responses).sort()).toEqual([
    "201",
    "400",
    "401",
    "403",
    "409",
    "413",
    "415",
    "422",
    "503",
  ]);
  expect(post.requestBody.content["multipart/form-data"].schema).toMatchObject({
    required: ["file"],
    additionalProperties: false,
    properties: { file: { format: "binary", maxLength: maxMediaBytes } },
  });
  const schema = z.fromJSONSchema(
    post.responses[201].content["application/json"].schema,
  );
  const response = await asset(await upload());
  expect(schema.safeParse({ data: response }).success).toBe(true);
  expect(
    schema.safeParse({ data: { ...response, filename: "x" } }).success,
  ).toBe(false);
  await query(
    "INSERT INTO media_assets VALUES ('legacy','image/png',20,?,1)",
    admin.id,
  ).run();
  await unavailable(await call("GET", item("legacy")));
});
