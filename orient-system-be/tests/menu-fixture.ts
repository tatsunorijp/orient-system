import { expect } from "vitest";
import {
  adminMenuResponse,
  publicMenuResponse,
  type ReorderMenuInput,
} from "../packages/contracts/catalog.ts";
import { send, products, query, seed } from "./categories-fixture.ts";
import { db } from "./harness.ts";
import { intercept } from "./media-fixture.ts";

export const menu = "/api/v1/admin/menu";
export const publicPath = "/api/v1/public/menu";
export const orderPath = "/api/v1/admin/menu/order";
type Options = Parameters<typeof send>[3];
export const submit = (body: unknown, options?: Options) =>
  send("PATCH", orderPath, body, options);
export const group = (categoryId: string | null, ...productIds: string[]) => ({
  categoryId,
  productIds,
});
export const request = (
  ...categories: ReorderMenuInput["categories"]
): ReorderMenuInput => ({ expectedOrderVersion: 1, categories });
export async function snapshot(options?: Options) {
  const res = await send("GET", menu, undefined, options);
  expect(res.status).toBe(200);
  return adminMenuResponse.parse(await res.json()).data;
}
export async function visible(options?: Options) {
  const res = await send("GET", publicPath, undefined, options);
  expect(res.status).toBe(200);
  return publicMenuResponse.parse(await res.json()).data;
}
export async function receipt(res: Response, orderVersion: number) {
  const bytes = await res.text();
  expect(res.status, bytes).toBe(200);
  expect(bytes).toBe(JSON.stringify({ data: { orderVersion } }));
  return bytes;
}
export async function sample() {
  const a = await seed("Z", 55),
    b = await seed("A", 66);
  const [x, y] = await products(a, 2),
    [u, v] = await products(null, 2);
  await query("INSERT INTO product_menu SELECT id,1,1 FROM products").run();
  const original = request(group(a, x, y), group(b), group(null, u, v));
  const change = request(group(b), group(a, y, x), group(null, v, u));
  return { a, b, x, y, u, v, original, change };
}

// The three reads form a single advisory batch. Interleave only at commit.
export function onCommit(
  action: (statements: D1PreparedStatement[]) => Promise<D1Result[]>,
) {
  return intercept(db, {
    batch: ((statements: D1PreparedStatement[]) =>
      statements.length === 3
        ? db.batch(statements)
        : action(statements)) as D1Database["batch"],
  });
}
