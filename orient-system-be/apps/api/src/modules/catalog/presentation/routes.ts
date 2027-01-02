import {
  currencies,
  maxMenuEntities,
  maxMultipartBytes,
  maxReorderBytes,
} from "../../../../../../packages/catalog/values.ts";
import type { Menu } from "../application/menu.ts";
import { boundedBytes } from "./body.ts";
import { OperationFailure } from "../../../shared/failure.ts";
import { multipart } from "./multipart.ts";
import type { Media } from "../application/media.ts";
import { Hono, type Context } from "hono";
import { z } from "zod";
import {
  adminMenuResponse,
  publicMenuResponse,
  reorderMenuInput,
  imageKey,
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
import { maxManagerBodyBytes } from "../../../shared/manager.ts";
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

const adminMenu = "/api/v1/admin/menu";
const reorder = adminMenu + "/order";
const publicMenu = "/api/v1/public/menu";
const mediaUploadPath = "/api/v1/admin/media";
const categories = "/api/v1/admin/categories";
const products = "/api/v1/admin/products";
const empty = z.strictObject({});

export function catalogStreamLimit(path: string, method: string) {
  if (method === "POST" && path === mediaUploadPath) return maxMultipartBytes;
  if (method === "PATCH" && path === reorder) return maxReorderBytes;
  if (
    (method === "GET" && path === adminMenu) ||
    ((method === "DELETE" || method === "GET") &&
      path.slice(0, path.lastIndexOf("/")) === mediaUploadPath)
  )
    return maxManagerBodyBytes;
}

export function catalogPreflight(path: string, method: string) {
  if (method === "PATCH" && path === reorder) return true;
  if (method === "POST" && path === mediaUploadPath) return true;
  if (method === "DELETE" && path.startsWith(mediaUploadPath + "/"))
    return imageKey.safeParse(path.slice(mediaUploadPath.length + 1)).success;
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
// Route-specific byte limits bound the stack. Match whole JSON strings so escaped
// quotes, braces and colons inside values never become structural tokens.
async function catalogBody<T>(
  c: Context<AppEnv>,
  schema: z.ZodType<T>,
  text?: string,
) {
  const body = await parseJson(c, schema, text);
  const objects: Set<string>[] = [];
  for (const match of (text ?? (await c.req.text())).matchAll(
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

// Wrangler can supply a stream even for a bodyless DELETE. Only EOF proves
// emptiness, including when Content-Length is zero or the first chunk is empty.
async function requireEmptyBody(request: Request) {
  const reader = request.body?.getReader();
  try {
    if (Number(request.headers.get("Content-Length")) > 0)
      throw new HttpError("VALIDATION_ERROR");
    if (!reader) return;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return;
      if (value.byteLength > maxManagerBodyBytes)
        throw new HttpError("FILE_TOO_LARGE");
      if (value.byteLength) throw new HttpError("VALIDATION_ERROR");
    }
  } catch (error) {
    void reader?.cancel().catch(() => {});
    if (error instanceof HttpError) throw error;
    throw new HttpError("VALIDATION_ERROR");
  } finally {
    reader?.releaseLock();
  }
}

export function mediaRoutes(resolve: (env: Bindings) => Media) {
  const router = new Hono<AppEnv>();
  const detail = mediaUploadPath + "/:key";
  async function key(c: Context<AppEnv>) {
    validate(empty, writeQuery(c));
    await requireEmptyBody(c.req.raw);
    const raw = new URL(c.req.url).pathname;
    return validate(imageKey, raw.slice(raw.lastIndexOf("/") + 1));
  }
  const read = (published: boolean) => async (c: Context<AppEnv>) => {
    if (c.req.method !== "GET") throw new HttpError("NOT_FOUND");
    if (new URL(c.req.url).origin !== c.env.API_ORIGIN)
      throw new HttpError("SERVICE_UNAVAILABLE");
    const mediaKey = await key(c);
    const image = await resolve(c.env).read(mediaKey, published);
    c.header("Cache-Control", "no-store");
    c.header("Content-Type", image.contentType);
    c.header("Content-Length", String(image.sizeBytes));
    c.header("ETag", image.etag);
    return c.body(image.body);
  };
  router.get(detail, read(false));
  router.get("/api/v1/public/media/:key", read(true));
  router.post(mediaUploadPath, async (c) => {
    const context = mutation(c);
    validate(empty, writeQuery(c));
    const file = await multipart(c.req.raw);
    return writeResponse(c, await resolve(c.env).upload(context, file));
  });
  router.delete(detail, async (c) => {
    const context = mutation(c);
    const mediaKey = await key(c);
    return writeResponse(c, await resolve(c.env).remove(context, mediaKey));
  });
  return router;
}

// Bound even malformed arrays before Zod builds a separate issue per item.
// A complete order above the technical envelope cannot be saved in parts.
const boundedOrder = z.preprocess((input) => {
  if (
    input &&
    typeof input === "object" &&
    "categories" in input &&
    Array.isArray(input.categories)
  ) {
    if (input.categories.length > maxMenuEntities)
      throw new HttpError("SERVICE_UNAVAILABLE");
    let size = 0;
    for (const group of input.categories) {
      if (group?.categoryId !== null) size++;
      if (Array.isArray(group?.productIds)) size += group.productIds.length;
      if (size > maxMenuEntities) throw new HttpError("SERVICE_UNAVAILABLE");
    }
  }
  return input;
}, reorderMenuInput);

export function menuRoutes(resolve: (env: Bindings) => Menu) {
  const router = new Hono<AppEnv>();
  async function read(c: Context<AppEnv>, path: string) {
    const url = new URL(c.req.url);
    if (c.req.method !== "GET" || url.pathname !== path)
      throw new HttpError("NOT_FOUND");
    if (
      url.origin !== c.env.API_ORIGIN ||
      url.protocol !== "https:" ||
      !c.env.DB
    )
      throw new OperationFailure("configuration");
    c.header("Cache-Control", "no-store");
    if (path === publicMenu) c.header("Access-Control-Allow-Origin", "*");
    validate(empty, writeQuery(c));
    await requireEmptyBody(c.req.raw);
  }
  router.get(adminMenu, async (c) => {
    await read(c, adminMenu);
    const { orderVersion, categories, products } = await resolve(c.env).admin();
    return c.json(
      adminMenuResponse.parse({
        data: {
          orderVersion,
          categories: categories.map(categoryData),
          products: products.map(productData),
        },
      }),
    );
  });
  router.get(publicMenu, async (c) => {
    await read(c, publicMenu);
    const currency = c.env.CURRENCY;
    if (!currencies.some((code) => code === currency))
      throw new OperationFailure("configuration");
    const { categories, products } = await resolve(c.env).published();
    return c.json(
      publicMenuResponse.parse({ data: { currency, categories, products } }),
    );
  });
  router.patch(reorder, async (c) => {
    if (new URL(c.req.url).pathname !== reorder)
      throw new HttpError("NOT_FOUND");
    const context = mutation(c);
    validate(empty, writeQuery(c));
    const text = c.req.raw.body
      ? new TextDecoder().decode(await boundedBytes(c.req.raw, maxReorderBytes))
      : "";
    const body = await catalogBody(c, boundedOrder, text);
    return writeResponse(c, await resolve(c.env).reorder(context, body));
  });
  return router;
}
