import { test, expect, vi } from "vitest";
import { cleanupMedia } from "../apps/api/src/modules/catalog/index.ts";
import { env } from "./harness.ts";
import {
  staff,
  admin,
  uuid,
  query,
  withFault,
  failure,
  send,
} from "./categories-fixture.ts";
import { collection } from "./products-fixture.ts";
import {
  asset,
  blue,
  bytes,
  call,
  due,
  effects,
  faultBatch,
  form,
  intent,
  item,
  media,
  none,
  once,
  png,
  published,
  retired,
  unavailable,
  upload,
  withPut,
  intercept,
} from "./media-fixture.ts";

test("MEDIA-05 receipt precedes availability, binds raw bytes and remains historical after retirement", async () => {
  const key = uuid();
  const first = await asset(await upload(key));
  const record = () =>
    query(
      "SELECT * FROM idempotency_records WHERE key=? AND operation='catalog.media.upload.v1' AND actor_id=?",
      key,
      admin.id,
    ).first<{
      response_body: string;
      created_at: number;
      expires_at: number;
    }>();
  const saved = (await record())!;
  expect(JSON.parse(saved.response_body)).toEqual({ data: first });
  expect(saved.expires_at - saved.created_at).toBe(86400000);
  const put = vi.fn(async () => {
    throw new Error("unexpected put");
  });
  const retry = () =>
    call("POST", media, form(png, "image/png", "different.bin"), {
      key,
      bucket: withPut(put),
    });
  expect(await asset(await retry())).toEqual(first);
  expect(blue.length).toBe(png.length);
  await failure(await upload(key, {}, blue), 409, "IDEMPOTENCY_CONFLICT");
  expect(await effects()).toEqual(once);
  const other = await staff("owner");
  expect(
    (await asset(await upload(key, { cookie: other.cookie }))).key,
  ).not.toBe(first.key);
  expect(
    (await call("DELETE", item(first.key), undefined, { key })).status,
  ).toBe(204);
  expect(await effects()).toEqual(retired);
  expect(await asset(await retry())).toEqual(first);
  expect(await record()).toEqual(saved);
  expect(put).not.toHaveBeenCalled();
  expect(await bytes(first.key)).toEqual(png);
  expect((await cleanupMedia(env)).removed).toBe(1);
  expect(await env.MEDIA.head(first.key)).toBeNull();
});

test("MEDIA-06 contenders join one durable reservation, conditional creation cannot overwrite the winner", async () => {
  const key = uuid();
  let winner!: string;
  let lostCondition = false;
  const bucket = withPut(async (k, file, options) => {
    expect((options?.onlyIf as Headers).get("If-None-Match")).toBe("*");
    expect((await intent(key))?.object_key).toBe(k);
    await failure(await upload(key, {}, blue), 409, "IDEMPOTENCY_CONFLICT");
    await failure(
      await send("POST", collection, { name: "Tea", imageKey: k }),
      422,
      "VALIDATION_ERROR",
    );
    winner = (await asset(await upload(key))).key;
    const version = (await env.MEDIA.head(k))!.version;
    const result = await env.MEDIA.put(k, file, options);
    lostCondition =
      result === null && (await env.MEDIA.head(k))!.version === version;
    return result;
  });
  const result = await asset(await upload(key, { bucket }));
  expect(lostCondition).toBe(true);
  expect(result.key).toBe(winner);
  expect(await bytes(winner)).toEqual(png);
  expect(await effects()).toEqual(once);
  expect(
    await query(
      "SELECT count(*) FROM media_intents WHERE client_key=?",
      key,
    ).raw(),
  ).toEqual([[1]]);
});

test("MEDIA-06 simultaneous finalizers converge in the guarded D1 batch", async () => {
  const key = uuid();
  let count = 0;
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const database = new Proxy(env.DB, {
    get(target, property) {
      if (property !== "batch") return Reflect.get(target, property);
      return async (statements: D1PreparedStatement[]) => {
        if (statements.length > 2) {
          if (++count === 2) release();
          await gate;
        }
        return target.batch(statements);
      };
    },
  });
  const responses = await Promise.all([
    upload(key, { database }),
    upload(key, { database }),
  ]);
  expect(await asset(responses[0])).toEqual(await asset(responses[1]));
  expect(count).toBe(2);
  expect(await effects()).toEqual(once);
});

test.each(["reservation", "business"] as const)(
  "MEDIA-06/07 %s loss before dispatch, after commit and during recovery",
  async (phase) => {
    for (const mode of ["reject", "lost", "offline"] as const) {
      const key = uuid();
      let puts = 0;
      const bucket = withPut(async (...args) => {
        puts++;
        return env.MEDIA.put(...args);
      });
      const response = await upload(key, {
        database: faultBatch(phase, mode),
        bucket,
      });
      if (mode === "lost") await asset(response);
      else await unavailable(response);
      const row = await intent(key);
      if (phase === "reservation" && mode !== "lost") {
        expect(puts).toBe(0);
        expect(row?.state).toBe(mode === "reject" ? undefined : "pending");
      } else {
        expect(puts).toBe(1);
        expect(row?.state).toBe(mode === "reject" ? "pending" : "ready");
        expect(await bytes(row!.object_key)).toEqual(png);
      }
      const retry = await asset(await upload(key));
      if (row) expect(retry.key).toBe(row.object_key);
      const logs = JSON.stringify(vi.mocked(console.error).mock.calls);
      for (const value of [
        key,
        "private lookup",
        "private acknowledgement",
        admin.cookie,
        retry.key,
        row?.sha256 ?? "private",
      ])
        expect(logs).not.toContain(value);
    }
    expect(await effects()).toEqual({
      uploads: 3,
      records: 3,
      assets: 3,
      deletes: 0,
    });
  },
);

test("MEDIA-07 rejected R2 put stays private and lost acknowledgement uses provider checksum", async () => {
  const key = uuid();
  await unavailable(
    await upload(key, {
      bucket: withPut(async () => {
        throw new Error("private provider");
      }),
    }),
  );
  const pending = (await intent(key))!;
  expect(pending.state).toBe("pending");
  expect(await env.MEDIA.head(pending.object_key)).toBeNull();
  expect(await effects()).toEqual(none);
  const data = await asset(
    await upload(key, {
      bucket: withPut(async (...args) => {
        await env.MEDIA.put(...args);
        throw new Error("private provider");
      }),
    }),
  );
  expect(data.key).toBe(pending.object_key);
  expect(await effects()).toEqual(once);
  expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toContain(
    "private provider",
  );
});

test("MEDIA-06/13 same-length alien object is neither adopted, overwritten nor deleted", async () => {
  const key = uuid();
  const bucket = withPut(async (k, file, options) => {
    await env.MEDIA.put(k, blue, {
      httpMetadata: options?.httpMetadata,
      customMetadata: options?.customMetadata,
      sha256: await crypto.subtle.digest("SHA-256", blue),
    });
    return env.MEDIA.put(k, file, options);
  });
  await unavailable(await upload(key, { bucket }));
  await unavailable(await upload(key));
  const { object_key: k } = (await intent(key))!;
  expect(await bytes(k)).toEqual(blue);
  await due(k);
  expect((await cleanupMedia(env)).storageFailures).toBeGreaterThan(0);
  expect(await bytes(k)).toEqual(blue);
  expect(await effects()).toEqual(none);
});

test.each([
  "BEFORE INSERT ON media_assets BEGIN SELECT RAISE(IGNORE); END",
  "BEFORE INSERT ON audit_logs WHEN NEW.action='media.uploaded' BEGIN SELECT RAISE(ABORT,'fault'); END",
  "AFTER INSERT ON audit_logs WHEN NEW.action='media.uploaded' BEGIN UPDATE media_assets SET size_bytes=1 WHERE key=NEW.resource_id; END",
  "BEFORE INSERT ON idempotency_records BEGIN SELECT RAISE(IGNORE); END",
])("MEDIA-07 complete rollback and retry after %s", async (trigger) => {
  const key = uuid();
  await withFault(trigger, async () => unavailable(await upload(key)));
  expect(await effects()).toEqual(none);
  const row = (await intent(key))!;
  expect(row.state).toBe("pending");
  expect(await bytes(row.object_key)).toEqual(png);
  await failure(await call("GET", published(row.object_key)), 404, "NOT_FOUND");
  const version = (await env.MEDIA.head(row.object_key))!.version;
  expect((await asset(await upload(key))).key).toBe(row.object_key);
  expect((await env.MEDIA.head(row.object_key))!.version).toBe(version);
  expect(await effects()).toEqual(once);
});

test.each([true, false])(
  "MEDIA-08 negative HEAD then delayed create after pending expiry, scheduler first %s",
  async (scheduled) => {
    const key = uuid();
    let late!: () => Promise<unknown>;
    await unavailable(
      await upload(key, {
        bucket: withPut(async (...args) => {
          late = () => env.MEDIA.put(...args);
          throw new Error("unknown");
        }),
      }),
    );
    const { object_key: old } = (await intent(key))!;
    expect(await env.MEDIA.head(old)).toBeNull();
    await due(old);
    if (scheduled) await cleanupMedia(env);
    const fresh = await asset(await upload(key, {}, blue));
    expect(fresh.key).not.toBe(old);
    expect(
      await query(
        "SELECT state FROM media_intents WHERE object_key=?",
        old,
      ).raw(),
    ).toEqual([["retired"]]);
    for (let streak = scheduled ? 2 : 1; streak <= 4; streak++) {
      await due(old);
      expect((await cleanupMedia(env)).absent).toBe(1);
      expect(
        await query(
          "SELECT absence_checks FROM media_intents WHERE object_key=?",
          old,
        ).raw(),
      ).toEqual([[streak]]);
    }
    await late();
    expect(await bytes(old)).toEqual(png);
    for (const path of [published(old), item(old)])
      await failure(await call("GET", path), 404, "NOT_FOUND");
    await failure(
      await send("POST", collection, { name: "Tea", imageKey: old }),
      422,
      "VALIDATION_ERROR",
    );
    await due(old);
    const before = Date.now();
    expect((await cleanupMedia(env)).removed).toBe(1);
    expect(await env.MEDIA.head(old)).toBeNull();
    const row = await query(
      "SELECT absence_checks,due_at FROM media_intents WHERE object_key=?",
      old,
    ).first<{ absence_checks: number; due_at: number }>();
    expect(row!.absence_checks).toBe(0);
    expect(row!.due_at).toBeGreaterThanOrEqual(before + 86400000);
    expect(row!.due_at).toBeLessThanOrEqual(Date.now() + 86400000);
    expect(await bytes(fresh.key)).toEqual(blue);
    expect(await effects()).toEqual(once);
  },
);

test("MEDIA-08 retirement beats a delayed finalizer and replay expiry never releases object identity", async () => {
  const key = uuid();
  const bucket = withPut(async (k, ...rest) => {
    await due(k);
    await cleanupMedia(env);
    return env.MEDIA.put(k, ...rest);
  });
  await unavailable(await upload(key, { bucket }));
  const { object_key: old, state } = (await intent(key))!;
  expect(state).toBe("retired");
  expect(await bytes(old)).toEqual(png);
  expect(await effects()).toEqual(none);
  const first = await asset(await upload(key));
  await query(
    "UPDATE idempotency_records SET created_at=1,expires_at=86400001 WHERE key=?",
    key,
  ).run();
  const second = await asset(await upload(key));
  expect(new Set([old, first.key, second.key]).size).toBe(3);
  expect(await bytes(first.key)).toEqual(png);
  expect(await effects()).toEqual({
    assets: 2,
    uploads: 2,
    records: 1,
    deletes: 0,
  });
});

test("MEDIA-08 a held same-intent create after successful delete cannot resurrect the retired asset", async () => {
  const key = uuid();
  const bucket = withPut(async (k, ...rest) => {
    const winner = await asset(await upload(key));
    expect(winner.key).toBe(k);
    expect((await call("DELETE", item(k))).status).toBe(204);
    expect(await bytes(k)).toEqual(png);
    expect((await cleanupMedia(env)).removed).toBe(1);
    expect(await env.MEDIA.head(k)).toBeNull();
    return env.MEDIA.put(k, ...rest);
  });
  const snapshot = await asset(await upload(key, { bucket }));
  expect(await bytes(snapshot.key)).toEqual(png);
  expect(await effects()).toEqual(retired);
  await failure(await call("GET", item(snapshot.key)), 404, "NOT_FOUND");
  await due(snapshot.key);
  await cleanupMedia(env);
  expect(await env.MEDIA.head(snapshot.key)).toBeNull();
  expect((await intent(key))?.state).toBe("retired");
});

test("MEDIA-06 a live winner between lookup and reservation prevents any second storage action", async () => {
  const key = uuid();
  let winner!: string;
  const database = intercept(env.DB, {
    async batch(statements) {
      winner = (await asset(await upload(key))).key;
      return env.DB.batch(statements);
    },
  });
  const put = vi.fn(async () => {
    throw new Error("unexpected put");
  });
  expect(
    (await asset(await upload(key, { database, bucket: withPut(put) }))).key,
  ).toBe(winner);
  expect(put).not.toHaveBeenCalled();
  expect(await effects()).toEqual(once);
  expect(
    await query(
      "SELECT COUNT(*) FROM media_intents WHERE actor_id=?",
      admin.id,
    ).raw(),
  ).toEqual([[1]]);
});

test("MEDIA-07 a lost R2 acknowledgement with unavailable evidence remains pending until verified", async () => {
  const key = uuid();
  const bucket = intercept(
    withPut(async (...args) => {
      await env.MEDIA.put(...args);
      throw new Error("private lost response");
    }),
    {
      async head() {
        throw new Error("private HEAD failure");
      },
    },
  );
  await unavailable(await upload(key, { bucket }));
  const row = (await intent(key))!;
  expect(row.state).toBe("pending");
  expect(await bytes(row.object_key)).toEqual(png);
  expect(await effects()).toEqual(none);
  expect((await asset(await upload(key))).key).toBe(row.object_key);
  expect(await effects()).toEqual(once);
});

test("MEDIA-05 corrupted public URL cannot redirect a historical upload replay", async () => {
  const key = uuid();
  await asset(await upload(key));
  await query(
    "UPDATE idempotency_records SET response_body=json_set(response_body,'$.data.url','https://untrusted.invalid/image') WHERE actor_id=? AND key=?",
    admin.id,
    key,
  ).run();
  await unavailable(await upload(key));
  expect(await effects()).toEqual(once);
});
