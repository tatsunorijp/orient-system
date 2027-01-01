import { expect } from "vitest";
import { createApp } from "../apps/api/src/app.ts";
import { mediaUploadResponse } from "../packages/contracts/catalog.ts";
import { api, origin, env } from "./harness.ts";
import { admin, uuid, query, failure } from "./categories-fixture.ts";

// One-pixel fixtures encoded with Pillow. The two PNGs have equal lengths.
export const png = Uint8Array.from(
  Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR42mP4z8AAAAMBAQD3A0FDAAAAAElFTkSuQmCC",
    "base64",
  ),
);
export const blue = Uint8Array.from(
  Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR42mNgYPgPAAEDAQA2dBFAAAAAAElFTkSuQmCC",
    "base64",
  ),
);
export const jpeg = Uint8Array.from(
  Buffer.from(
    "/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/2wBDAQkJCQwLDBgNDRgyIRwhMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjL/wAARCAABAAEDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAb/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFAEBAAAAAAAAAAAAAAAAAAAABv/EABQRAQAAAAAAAAAAAAAAAAAAAAD/2gAMAwEAAhEDEQA/AIoAaD3/2Q==",
    "base64",
  ),
);
export const webp = Uint8Array.from(
  Buffer.from(
    "UklGRiQAAABXRUJQVlA4IBgAAABQAQCdASoBAAEAAUAmJaQABHQAAORAAAA=",
    "base64",
  ),
);

// Two-pixel-square static fixtures encoded with Pillow and a two-frame animation.
export const progressive = Uint8Array.from(
  Buffer.from(
    "/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/2wBDAQkJCQwLDBgNDRgyIRwhMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjL/wgARCAACAAIDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAX/xAAVAQEBAAAAAAAAAAAAAAAAAAAEBf/aAAwDAQACEAMQAAABkAl//8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABBQJ//8QAFBEBAAAAAAAAAAAAAAAAAAAAAP/aAAgBAwEBPwF//8QAFBEBAAAAAAAAAAAAAAAAAAAAAP/aAAgBAgEBPwF//8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQAGPwJ//8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPyF//9oADAMBAAIAAwAAABAL/8QAFBEBAAAAAAAAAAAAAAAAAAAAAP/aAAgBAwEBPxB//8QAFBEBAAAAAAAAAAAAAAAAAAAAAP/aAAgBAgEBPxB//8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxB//9k=",
    "base64",
  ),
);
export const transparentPng = Uint8Array.from(
  Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAYAAABytg0kAAAAFUlEQVR4nGPkEpFrYGBgYGACESAMAAriAMDyiH7xAAAAAElFTkSuQmCC",
    "base64",
  ),
);
export const transparentWebp = Uint8Array.from(
  Buffer.from(
    "UklGRk4AAABXRUJQVlA4WAoAAAAQAAAAAQAAAQAAQUxQSAUAAAAAgICAgABWUDggIgAAAHABAJ0BKgIAAgABQCYllAJ0AUAAAP78N4FX99ToPivgAAA=",
    "base64",
  ),
);
export const losslessAlpha = Uint8Array.from(
  Buffer.from("UklGRh4AAABXRUJQVlA4TBEAAAAvAUAAEAdQiirUo4CBiOh/AAA=", "base64"),
);
export const animatedPng = Uint8Array.from(
  Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAYAAABytg0kAAAACGFjVEwAAAACAAAAAPONk3AAAAAaZmNUTAAAAAAAAAACAAAAAgAAAAAAAAAAAAAAAQAA2WEaUQAAABVJREFUeJxj5BKRa2BgYGBgAhEgDAAK4gDA8oh+8QAAABpmY1RMAAAAAQAAAAIAAAACAAAAAAAAAAAAAAABAABCEvCFAAAAGWZkQVQAAAACeJxj/M/wv4KBgYGBCUSAMAAmpgJ6XwzXgwAAAABJRU5ErkJggg==",
    "base64",
  ),
);
export const animatedWebp = Uint8Array.from(
  Buffer.from(
    "UklGRsQAAABXRUJQVlA4WAoAAAACAAAAAQAAAQAAQU5JTQYAAAAAAAAAAABBTk1GRgAAAAAAAAAAAAEAAAEAAGQAAAJWUDggLgAAADABAJ0BKgIAAgABQCYloAADcAD++1Xj//9Lg//6XB//0uD/0uD/+tXlV6yroABBTk1GSgAAAAAAAAAAAAEAAAEAAGQAAABWUDggMgAAADQBAJ0BKgIAAgAAACYloAADcAD+8ut///mwP/bz/wR6Af//0uD//pcH//S4P/SkAAAA",
    "base64",
  ),
);

export const media = "/api/v1/admin/media";
export const item = (key: string) => media + "/" + key;
export const published = (key: string) => "/api/v1/public/media/" + key;
const app = createApp();
export function form(file = png, type = "image/png", filename = "a.png") {
  const data = new FormData();
  data.append("file", new Blob([file], { type }), filename);
  return data;
}
type Options = {
  cookie?: string;
  key?: string | null;
  database?: D1Database;
  bucket?: R2Bucket;
  from?: string;
  headers?: Record<string, string>;
};
export function call(
  method: string,
  path: string,
  body?: BodyInit,
  options: Options = {},
) {
  const {
    cookie = admin.cookie,
    from = origin,
    key = method === "GET" ? null : uuid(),
    database = env.DB,
    bucket = env.MEDIA,
    headers,
  } = options;
  return app.request(
    api + path,
    {
      method,
      body,
      headers: {
        cookie,
        origin: from,
        ...(key === null ? {} : { "Idempotency-Key": key }),
        ...headers,
      },
    },
    { ...env, DB: database, MEDIA: bucket },
  );
}
export const upload = (key = uuid(), opts: Options = {}, file = png) =>
  call("POST", media, form(file), { key, ...opts });
export async function asset(res: Response) {
  const body = await res.json();
  expect(res.status, JSON.stringify(body)).toBe(201);
  return mediaUploadResponse.parse(body).data;
}
export const intent = (key: string) =>
  query(
    "SELECT * FROM media_intents WHERE actor_id=? AND client_key=? ORDER BY rowid DESC",
    admin.id,
    key,
  ).first<{
    state: string;
    generation: string;
    object_key: string;
    sha256: string;
    due_at: number | null;
  }>();
export const effects = async () =>
  query(
    `SELECT
  (SELECT count(*) FROM media_assets WHERE created_by_user_id=?1) AS assets,
  (SELECT count(*) FROM audit_logs WHERE actor_user_id=?1 AND action='media.uploaded') AS uploads,
  (SELECT count(*) FROM audit_logs WHERE actor_user_id=?1 AND action='media.deleted') AS deletes,
  (SELECT count(*) FROM idempotency_records WHERE actor_id=?1 AND operation GLOB 'catalog.media.*') AS records`,
    admin.id,
  ).first();
export const none = { assets: 0, uploads: 0, deletes: 0, records: 0 };
export const once = { assets: 1, uploads: 1, deletes: 0, records: 1 };
export const retired = { assets: 0, uploads: 1, deletes: 1, records: 2 };
export function intercept<T extends object>(
  binding: T,
  overrides: Partial<T>,
): T {
  return new Proxy(binding, {
    get(target, key) {
      return Reflect.get(overrides, key) ?? Reflect.get(target, key);
    },
  });
}

export const unavailable = (res: Response) =>
  failure(res, 503, "SERVICE_UNAVAILABLE");
export const due = (key: string) =>
  query(
    "UPDATE media_intents SET due_at=1 WHERE object_key=? AND state<>'ready'",
    key,
  ).run();
export const bytes = async (key: string) =>
  new Uint8Array(await (await env.MEDIA.get(key))!.arrayBuffer());
export function withPut(
  action: (...args: Parameters<R2Bucket["put"]>) => Promise<R2Object | null>,
) {
  return intercept(env.MEDIA, { put: action as R2Bucket["put"] });
}

// Intercept only the reservation (two statements) or BE-02 business batch.
// Every acknowledged or lost-ack commit is a real local SQLite transaction.
export function faultBatch(
  phase: "reservation" | "business",
  mode: "reject" | "lost" | "offline",
) {
  let offline = false;
  return intercept(env.DB, {
    prepare(sql) {
      if (offline) throw new Error("private lookup");
      return env.DB.prepare(sql);
    },
    async batch(statements) {
      if ((statements.length === 2) !== (phase === "reservation"))
        return env.DB.batch(statements);
      if (mode !== "reject") await env.DB.batch(statements);
      offline = mode === "offline";
      throw new Error("private acknowledgement");
    },
  });
}
