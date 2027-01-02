import { sql, type SQL } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { administrators as roles } from "../../access/index.ts";
import {
  createD1Write,
  type Assertion,
  type WritePlan,
} from "../../idempotency/index.ts";
import { CatalogRequestError } from "../application/execute.ts";
import type {
  Creation,
  Edit,
  Deletion,
  NamedProduct,
  ProductReads,
} from "../application/products.ts";
import { advance, changeTime, positionStep } from "../domain/category.ts";
import { CatalogError } from "../domain/product.ts";
import {
  mergeProduct,
  productOrder,
  type ProductFields,
} from "../domain/product-change.ts";
import { imageUrl } from "../domain/image.ts";
import { readyImage } from "./media-reads.ts";
import { productTail, readOrder } from "./order.ts";
import {
  activeCategory,
  productState,
  productSteps,
} from "./product-statements.ts";

type Change =
  | { action: "product.created"; current: null; fields: ProductFields }
  | { action: "product.updated"; current: NamedProduct; fields: ProductFields }
  | { action: "product.deleted"; current: NamedProduct; fields: null };

function rejected(code: CatalogRequestError["code"]): WritePlan {
  return { kind: "rejected", error: new CatalogRequestError(code) };
}

function unchanged(p: NamedProduct): [Assertion, Assertion] {
  return [
    {
      reason: "VERSION_MISMATCH",
      condition: sql`EXISTS(SELECT 1 FROM products WHERE id=${p.id} AND version=${p.version} AND deleted_at IS NULL)`,
    },
    { reason: "REFERENCE_CHANGED", condition: productState(p) },
  ];
}

// A destination tail can change without a menu revision. The incoming product
// cannot already belong to this sequence. Exclude it to repeat the exact
// predecessor proof after the append, including tied positions and empty groups.
async function destination(
  db: D1Database,
  categoryId: string | null,
  enabled: boolean,
  id: string,
) {
  const query = productTail(categoryId, enabled, id);
  const last = await drizzle(db).get<{ id: string; sort_order: number }>(query);
  return {
    position: last?.sort_order ?? 0,
    condition: last
      ? sql`EXISTS(SELECT 1 FROM (${query}) WHERE id=${last.id} AND sort_order=${last.sort_order})`
      : sql`NOT EXISTS(${query})`,
  };
}

export function productWrites(
  db: D1Database,
  reads: ProductReads,
  project: (p: NamedProduct) => unknown,
  accepts: (value: unknown) => boolean,
  origin: string,
) {
  async function plan(
    { action, current, fields }: Change,
    requested?: string | null,
  ): Promise<WritePlan> {
    const values = action === "product.deleted" ? current : fields;
    const id = current?.id ?? crypto.randomUUID();
    const preconditions: [Assertion, ...Assertion[]] = current
      ? unchanged(current)
      : [
          {
            reason: "MEMBERSHIP_CHANGED",
            condition: sql`NOT EXISTS(SELECT 1 FROM products WHERE id=${id})`,
          },
        ];
    const imageKey =
      requested === undefined ? (current?.imageKey ?? null) : requested;
    const url =
      requested === undefined
        ? (current?.imageUrl ?? null)
        : requested === null
          ? null
          : imageUrl(origin, requested);
    const ready = requested ? readyImage(requested) : null;
    if (ready) {
      if (!(await drizzle(db).get(sql`SELECT 1 WHERE ${ready}`)))
        return rejected("VALIDATION_ERROR");
      preconditions.push({ reason: "REFERENCE_CHANGED", condition: ready });
    }
    if (
      current &&
      fields === current &&
      imageKey === current.imageKey &&
      url === current.imageUrl
    )
      return {
        kind: "noop",
        preconditions,
        response: { data: project(current) },
      };

    const categoryId = values.categoryId;
    let categoryName = current?.categoryName ?? null;
    if (categoryId !== current?.categoryId) {
      categoryName = null;
      if (categoryId !== null) {
        categoryName = await reads.categoryName(categoryId);
        if (categoryName === null) return rejected("VALIDATION_ERROR");
        preconditions.push({
          reason: "REFERENCE_CHANGED",
          condition: activeCategory(categoryId, categoryName),
        });
      }
    }
    const { append, enabled, structural, addsMember } = productOrder(
      current,
      fields,
    );
    const [tail, order] = await Promise.all([
      append ? destination(db, categoryId, enabled, id) : null,
      structural ? readOrder(db, { addsMember }) : null,
    ]);
    if (order && !order.hasRoom) return rejected("MENU_CAPACITY_EXCEEDED");
    const sortOrder = tail
      ? advance(tail.position, positionStep)
      : current?.sortOrder;
    if (sortOrder === undefined)
      throw new RangeError("Missing product position");
    const date = changeTime(
      Date.now(),
      current?.lastUpdatedAt.getTime() ?? 0,
      order?.updated ?? 0,
    );
    const row: NamedProduct = {
      ...values,
      id,
      categoryName,
      imageKey,
      imageUrl: url,
      version: current ? advance(current.version) : 1,
      sortOrder,
      createdAt: current?.createdAt ?? date,
      lastUpdatedAt: date,
      deletedAt: fields ? null : date,
    };
    const writes = productSteps(current, row);
    const postconditions: [SQL, ...SQL[]] = [productState(row)];
    if (ready) postconditions.push(ready);
    if (tail) {
      preconditions.push({
        reason: "MEMBERSHIP_CHANGED",
        condition: tail.condition,
      });
      postconditions.push(tail.condition);
    }
    if (order) {
      preconditions.push(order.guard);
      writes.push(order.bump(date.getTime()));
      postconditions.push(order.result(date.getTime()));
    }
    return {
      kind: "change",
      preconditions,
      writes,
      postconditions,
      audit: { action, resourceId: id },
      response: fields ? { data: project(row) } : null,
    };
  }

  const create = createD1Write<Creation>(
    db,
    {
      name: "catalog.product.create.v1",
      method: "POST",
      roles,
      status: 201,
      accepts,
    },
    async ({ body }) =>
      plan(
        { action: "product.created", current: null, fields: body },
        body.imageKey,
      ),
  );

  const edit = createD1Write<Edit>(
    db,
    {
      name: "catalog.product.update.v1",
      method: "PATCH",
      roles,
      status: 200,
      accepts,
    },
    async ({ path: { id }, body }) => {
      const current = await reads.find(id);
      if (!current) return rejected("NOT_FOUND");
      if (current.version !== body.expectedVersion)
        return rejected("VERSION_CONFLICT");
      try {
        return plan(
          {
            action: "product.updated",
            current,
            fields: mergeProduct(current, body),
          },
          body.imageKey,
        );
      } catch (error) {
        if (error instanceof CatalogError) return rejected("VALIDATION_ERROR");
        throw error;
      }
    },
  );
  const remove = createD1Write<Deletion>(
    db,
    { name: "catalog.product.delete.v1", method: "DELETE", roles, status: 204 },
    async ({ path: { id }, query }) => {
      const current = await reads.find(id);
      if (!current) return rejected("NOT_FOUND");
      if (current.version !== query.expectedVersion)
        return rejected("VERSION_CONFLICT");
      return plan({ action: "product.deleted", current, fields: null });
    },
  );
  return { create, edit, remove };
}
