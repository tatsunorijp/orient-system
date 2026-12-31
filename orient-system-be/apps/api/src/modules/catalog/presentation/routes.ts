import { Hono, type Context } from "hono";
import { z } from "zod";
import {
  createProductInput,
  updateProductInput,
  productsQuery,
  productsResponse,
  productResponse,
  categoriesQuery,
  categoriesResponse,
  catalogId,
  categoryResponse,
  createCategoryInput,
  deleteQuery,
  updateCategoryInput,
} from "../../../../../../packages/contracts/catalog.ts";
import type { Bindings } from "../../../env.ts";
import {
  HttpError,
  parseJson,
  requireActor,
  type AppEnv,
} from "../../../shared/http.ts";
import { administrators } from "../../access/index.ts";
import {
  type Snapshot,
  type WriteContext,
  writeContext,
  writeQuery,
  writeResponse,
} from "../../idempotency/index.ts";
import type { Categories } from "../application/categories.ts";
import type { Products } from "../application/products.ts";
import { productData } from "./product.ts";
import { categoryData } from "./category.ts";

const categories = "/api/v1/admin/categories";
const products = "/api/v1/admin/products";
const empty = z.strictObject({});

export function catalogPreflight(path: string, method: string) {
  return [categories, products].some((collection) => {
    if (method === "POST") return path === collection;
    return (
      (method === "PATCH" || method === "DELETE") &&
      path.startsWith(collection + "/") &&
      catalogId.safeParse(path.slice(collection.length + 1)).success
    );
  });
}

function validate<T>(schema: z.ZodType<T>, input: unknown) {
  const result = schema.safeParse(input);
  if (!result.success) throw new HttpError("VALIDATION_ERROR");
  return result.data;
}

function mutation(c: Context<AppEnv>) {
  if (!administrators.includes(requireActor(c).user.role))
    throw new HttpError("FORBIDDEN");
  return writeContext(c);
}

// Hono's json() parses the cached original text. Scan that same text since
// reserializing would lose duplicate keys, including escaped equivalents.
// The 8192-byte limit bounds the stack. Match whole JSON strings so escaped
// quotes, braces and colons inside values never become structural tokens.
async function catalogBody<T>(c: Context<AppEnv>, schema: z.ZodType<T>) {
  const body = await parseJson(c, schema);
  const objects: Set<string>[] = [];
  for (const match of (await c.req.text()).matchAll(
    /[{}]|("(?:[^"\\]|\\.)*")\s*(:)?/g,
  )) {
    if (match[0] === "{") objects.push(new Set());
    else if (match[0] === "}") objects.pop();
    else if (match[2]) {
      const fields = objects[objects.length - 1];
      const key: string = JSON.parse(match[1]);
      if (fields.has(key)) throw new HttpError("VALIDATION_ERROR");
      fields.add(key);
    }
  }
  return body;
}

// Both resources share the same keyed HTTP boundary and deletion contract.
function mutations<C, E>(
  router: Hono<AppEnv>,
  collection: string,
  resolve: (env: Bindings) => {
    create(context: WriteContext, body: C): Promise<Snapshot>;
    edit(context: WriteContext, id: string, body: E): Promise<Snapshot>;
    remove(
      context: WriteContext,
      id: string,
      query: { expectedVersion: number },
    ): Promise<Snapshot>;
  },
  createSchema: z.ZodType<C>,
  editSchema: z.ZodType<E>,
) {
  const detail = collection + "/:id";
  router.post(collection, async (c) => {
    const context = mutation(c);
    validate(empty, writeQuery(c));
    const body = await catalogBody(c, createSchema);
    return writeResponse(c, await resolve(c.env).create(context, body));
  });
  router.patch(detail, async (c) => {
    const context = mutation(c);
    const id = validate(catalogId, c.req.param("id"));
    validate(empty, writeQuery(c));
    const body = await catalogBody(c, editSchema);
    return writeResponse(c, await resolve(c.env).edit(context, id, body));
  });
  router.delete(detail, async (c) => {
    const context = mutation(c);
    const id = validate(catalogId, c.req.param("id"));
    const query = validate(deleteQuery, writeQuery(c));
    if ((await c.req.arrayBuffer()).byteLength)
      throw new HttpError("VALIDATION_ERROR");
    return writeResponse(c, await resolve(c.env).remove(context, id, query));
  });
}

export function categoryRoutes(resolve: (env: Bindings) => Categories) {
  const collection = categories,
    detail = collection + "/:id";
  const router = new Hono<AppEnv>();
  router.get(collection, async (c) => {
    const page = validate(categoriesQuery, writeQuery(c));
    const { categories, total } = await resolve(c.env).list(page);
    return c.json(
      categoriesResponse.parse({
        data: categories.map(categoryData),
        pagination: { offset: page.offset, limit: page.limit, total },
      }),
    );
  });
  router.get(detail, async (c) => {
    validate(empty, writeQuery(c));
    const id = validate(catalogId, c.req.param("id"));
    return c.json(
      categoryResponse.parse({
        data: categoryData(await resolve(c.env).detail(id)),
      }),
    );
  });
  mutations(
    router,
    collection,
    resolve,
    createCategoryInput,
    updateCategoryInput,
  );
  return router;
}

export function productRoutes(resolve: (env: Bindings) => Products) {
  const collection = products,
    detail = collection + "/:id";
  const router = new Hono<AppEnv>();
  router.get(collection, async (c) => {
    const page = validate(productsQuery, writeQuery(c));
    const { products, total } = await resolve(c.env).list(page);
    return c.json(
      productsResponse.parse({
        data: products.map(productData),
        pagination: { offset: page.offset, limit: page.limit, total },
      }),
    );
  });
  router.get(detail, async (c) => {
    validate(empty, writeQuery(c));
    const id = validate(catalogId, c.req.param("id"));
    return c.json(
      productResponse.parse({
        data: productData(await resolve(c.env).detail(id)),
      }),
    );
  });
  mutations(
    router,
    collection,
    resolve,
    createProductInput,
    updateProductInput,
  );
  return router;
}
