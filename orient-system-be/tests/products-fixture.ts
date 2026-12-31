import { expect } from "vitest";
import {
  productResponse,
  productsResponse,
} from "../packages/contracts/catalog.ts";
import { send } from "./categories-fixture.ts";

export const collection = "/api/v1/admin/products";
export const item = (id: string) => collection + "/" + id;
export const deletion = (id: string, version = 1) =>
  item(id) + "?expectedVersion=" + version;
export const menu = { isEnabled: true, isAvailable: false };
export const inventory = {
  isEnabled: true,
  unit: "kg",
  stockQuantity: 1.001,
  minimumStock: 1.001,
};
export const both = {
  name: "Café",
  salePrice: 0,
  purchasePrice: 500,
  menu,
  inventory,
};
type Options = Parameters<typeof send>[3];
export async function read(res: Response, status = 200) {
  const body: unknown = await res.json();
  expect(res.status, JSON.stringify(body)).toBe(status);
  return productResponse.parse(body).data;
}
export async function create(body: object = both, options?: Options) {
  return read(await send("POST", collection, body, options), 201);
}
export async function edit(
  id: string,
  expectedVersion: number,
  fields: object,
  options?: Options,
) {
  return read(
    await send("PATCH", item(id), { expectedVersion, ...fields }, options),
  );
}
export async function list(
  params: Record<string, string> = {},
  options?: Options,
) {
  const res = await send(
    "GET",
    collection + "?" + new URLSearchParams(params),
    undefined,
    options,
  );
  expect(res.status).toBe(200);
  return productsResponse.parse(await res.json());
}
