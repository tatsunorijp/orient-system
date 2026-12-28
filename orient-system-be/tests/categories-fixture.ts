import { afterEach, beforeAll, beforeEach, expect, vi } from "vitest";
import { createApp } from "../apps/api/src/app.ts";
import { normalizedName } from "../packages/catalog/values.ts";
import { categoryResponse } from "../packages/contracts/catalog.ts";
import { api, cookieFor, create, db, env, origin } from "./harness.ts";

export const collection = "/api/v1/admin/categories";
export const item = (id: string) => collection + "/" + id;
export const deletion = (id: string, version = 1) => item(id) + "?expectedVersion=" + version;
export const uuid = () => crypto.randomUUID() as string;

export async function staff(role: string) {
  const account = await create(uuid(), role);
  return { ...account, cookie: await cookieFor(account.email) };
}

export const query = (sql: string, ...args: unknown[]) => db.prepare(sql).bind(...args);
export const order = () => query("SELECT order_version,last_updated_at FROM menu_order").first<{
  order_version: number; last_updated_at: number;
}>();
let initial: NonNullable<Awaited<ReturnType<typeof order>>>;
export let admin: Awaited<ReturnType<typeof staff>>;
const app = createApp();

beforeAll(async () => {
  admin = await staff("admin");
  initial = (await order())!;
});
beforeEach(() => {
  vi.spyOn(console, "info").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(async () => {
  vi.restoreAllMocks();
  await db.batch([
    ...["product_menu", "product_inventory", "products", "categories", "idempotency_records", "audit_logs", "media_assets"]
      .map((table) => db.prepare("DELETE FROM " + table)),
    query("UPDATE menu_order SET order_version=?,last_updated_at=?", initial.order_version, initial.last_updated_at),
  ]);
});

type Options = { key?: string | null; cookie?: string; from?: string; type?: string; database?: D1Database };
export function send(method: string, path: string, body?: unknown, options: Options = {}) {
  const { key = method === "GET" ? null : uuid(), cookie = admin.cookie, from = origin, type = "application/json", database = db } = options;
  return app.request(api + path, {
    method, headers: { cookie, origin: from, "Content-Type": type, ...(key === null ? {} : {"Idempotency-Key": key}) },
    body: typeof body === "string" ? body : JSON.stringify(body),
  }, { ...env, DB: database });
}

export async function failure(response: Response, status: number, code: string) {
  expect(response.status).toBe(status);
  expect(response.headers.get("Cache-Control")).toBe("no-store");
  expect(response.headers.get("X-Content-Type-Options")).toBe("nosniff");
  expect(await response.json()).toEqual({ error: {
    code, requestId: response.headers.get("X-Request-Id"), message: expect.any(String),
  } });
}

export async function read(response: Response, status = 200) {
  expect(response.status).toBe(status);
  return categoryResponse.parse(await response.json()).data;
}

export async function seed(name = uuid(), position = 100, description: string | null = null) {
  const id = uuid();
  await query("INSERT INTO categories(id,name,normalized_name,description,sort_order,created_at,last_updated_at) VALUES (?,?,?,?,?,100,100)",
    id, name, normalizedName(name), description, position).run();
  return id;
}

export async function products(id: string | null, size: number) {
  const ids = Array.from({length: size}, uuid);
  await query(`INSERT INTO products(id,name,normalized_name,category_id,sort_order,created_at,last_updated_at,sale_price,purchase_price)
    SELECT value,'Tea','tea',?,10*(key+1),100,100,500,300 FROM json_each(?)`,
    id, JSON.stringify(ids)).run();
  return ids;
}

export async function state() {
  const rows = await db.batch<Record<string, unknown>>(["categories", "products", "product_menu", "product_inventory", "menu_order", "audit_logs", "idempotency_records", "write_assertions"]
    .map((table) => db.prepare("SELECT * FROM " + table + " ORDER BY rowid")));
  return rows.map((result) => result.results);
}

export function beforeBatch(action: () => Promise<unknown>) {
  return new Proxy(db, {
    get(target, key) {
      if (key !== "batch") return Reflect.get(target, key);
      return async (statements: D1PreparedStatement[]) => {
        await action();
        return target.batch(statements);
      };
    },
  });
}
