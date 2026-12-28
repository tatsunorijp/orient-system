import { Hono, type Context } from "hono";
import { z } from "zod";
import {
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
  writeContext,
  writeQuery,
  writeResponse,
} from "../../idempotency/index.ts";
import type { Categories } from "../application/categories.ts";
import { categoryData } from "./category.ts";

const collection = "/api/v1/admin/categories";
const detail = collection + "/:id";
const empty = z.strictObject({});

export function categoryPreflight(path: string, method: string) {
  if (method === "POST") return path === collection;
  return (
    (method === "PATCH" || method === "DELETE") &&
    path.startsWith(collection + "/") &&
    catalogId.safeParse(path.slice(collection.length + 1)).success
  );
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
// This single set is valid only for flat category bodies, never nested objects.
async function categoryBody<T>(c: Context<AppEnv>, schema: z.ZodType<T>) {
  const body = await parseJson(c, schema);
  const fields = new Set<string>();
  for (const match of (await c.req.text()).matchAll(
    /("(?:[^"\\]|\\.)*")\s*(:)?/g,
  )) {
    if (!match[2]) continue;
    const key: string = JSON.parse(match[1]);
    if (fields.has(key)) throw new HttpError("VALIDATION_ERROR");
    fields.add(key);
  }
  return body;
}

export function categoryRoutes(resolve: (env: Bindings) => Categories) {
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
  router.post(collection, async (c) => {
    const context = mutation(c);
    validate(empty, writeQuery(c));
    const body = await categoryBody(c, createCategoryInput);
    return writeResponse(c, await resolve(c.env).create(context, body));
  });
  router.patch(detail, async (c) => {
    const context = mutation(c);
    const id = validate(catalogId, c.req.param("id"));
    validate(empty, writeQuery(c));
    const body = await categoryBody(c, updateCategoryInput);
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
  return router;
}
