import { CatalogRequestError } from "../application/execute.ts";
import { sql } from "drizzle-orm";
import { normalizedName } from "../../../../../../packages/catalog/values.ts";
import { administrators } from "../../access/index.ts";
import {
  createD1Write,
  type Assertion,
  type WritePlan,
} from "../../idempotency/index.ts";
import {
  type CategoryReads,
  type Creation,
  type Edit,
  type Deletion,
} from "../application/categories.ts";
import {
  advance,
  changeTime,
  editCategory,
  newCategory,
  type CountedCategory,
} from "../domain/category.ts";
import { categoryTail, menuTail, readOrder } from "./order.ts";
import { loadMembers, unlinkMembers } from "./members.ts";

function unique(name: string, except?: string): Assertion {
  return {
    reason: "UNIQUE_CONFLICT",
    condition: sql`NOT EXISTS(SELECT 1 FROM categories
      WHERE normalized_name=${normalizedName(name)} AND deleted_at IS NULL
        ${except ? sql`AND id<>${except}` : sql.empty()})`,
  };
}

function state(row: CountedCategory) {
  return sql`EXISTS(SELECT 1 FROM categories WHERE id=${row.id}
    AND name=${row.name} AND normalized_name=${normalizedName(row.name)}
    AND description IS ${row.description} AND version=${row.version}
    AND sort_order=${row.sortOrder} AND created_at=${row.createdAt.getTime()}
    AND last_updated_at=${row.lastUpdatedAt.getTime()} AND deleted_at IS ${row.deletedAt?.getTime() ?? null})
    AND (SELECT count(*) FROM products WHERE category_id=${row.id}
      AND deleted_at IS NULL)=${row.productCount}`;
}

function unchanged(row: CountedCategory): [Assertion, Assertion] {
  return [
    {
      reason: "VERSION_MISMATCH",
      condition: sql`EXISTS(SELECT 1 FROM categories WHERE id=${row.id}
        AND deleted_at IS NULL AND version=${row.version})`,
    },
    { reason: "MEMBERSHIP_CHANGED", condition: state(row) },
  ];
}

function rejected(code: CatalogRequestError["code"]): WritePlan {
  return { kind: "rejected", error: new CatalogRequestError(code) };
}

export function categoryWrites(
  db: D1Database,
  reads: CategoryReads,
  project: (category: CountedCategory) => unknown,
  accepts: (value: unknown) => boolean,
) {
  const roles = administrators;
  const create = createD1Write<Creation>(
    db,
    {
      name: "catalog.category.create.v1",
      method: "POST",
      roles,
      status: 201,
      accepts,
    },
    async ({ body }) => {
      const order = await readOrder(db, {
        tailQuery: categoryTail,
        addsMember: true,
      });
      if (!order.hasRoom) return rejected("MENU_CAPACITY_EXCEEDED");
      const date = changeTime(Date.now(), order.updated);
      const time = date.getTime();
      const row = newCategory(crypto.randomUUID(), body, order.tail, date);
      return {
        kind: "change",
        preconditions: [unique(row.name), order.guard],
        writes: [
          {
            statement: sql`INSERT INTO categories(id,name,normalized_name,description,sort_order,created_at,last_updated_at)
            VALUES(${row.id},${row.name},${normalizedName(row.name)},${row.description},${row.sortOrder},${time},${time})`,
            expectedChanges: 1,
          },
          order.bump(time),
        ],
        audit: { action: "category.created", resourceId: row.id },
        postconditions: [state(row), order.result(time)],
        response: { data: project(row) },
      };
    },
  );

  const edit = createD1Write<Edit>(
    db,
    {
      name: "catalog.category.update.v1",
      method: "PATCH",
      roles,
      status: 200,
      accepts,
    },
    async ({ path: { id }, body }) => {
      const current = await reads.find(id);
      if (!current) return rejected("NOT_FOUND");
      if (body.expectedVersion !== current.version)
        return rejected("VERSION_CONFLICT");
      const row = editCategory(current, body, Date.now());
      const preconditions = unchanged(current);
      const response = { data: project(row) };
      if (row === current) return { kind: "noop", preconditions, response };

      const fields = [
        sql`version=${row.version}`,
        sql`last_updated_at=${row.lastUpdatedAt.getTime()}`,
      ];
      if (row.name !== current.name) {
        preconditions.push(unique(row.name, id));
        fields.push(
          sql`name=${row.name},normalized_name=${normalizedName(row.name)}`,
        );
      }
      if (row.description !== current.description)
        fields.push(sql`description=${row.description}`);
      return {
        kind: "change",
        preconditions,
        response,
        writes: [
          {
            statement: sql`UPDATE categories SET ${sql.join(fields, sql`, `)}
          WHERE id=${id} AND deleted_at IS NULL AND version=${current.version}`,
            expectedChanges: 1,
          },
        ],
        audit: { action: "category.updated", resourceId: id },
        postconditions: [state(row)],
      };
    },
  );

  const remove = createD1Write<Deletion>(
    db,
    {
      name: "catalog.category.delete.v1",
      method: "DELETE",
      roles,
      status: 204,
    },
    async ({ path: { id }, query }) => {
      const current = await reads.find(id);
      if (!current) return rejected("NOT_FOUND");
      if (query.expectedVersion !== current.version)
        return rejected("VERSION_CONFLICT");
      const members = await loadMembers(db, id, current.productCount);
      if (!members) return rejected("CATALOG_CONFLICT");
      const order = await readOrder(db, {
        tailQuery: menuTail,
        addsMember: false,
      });
      const latest = members.reduce(
        (max, p) => Math.max(max, p.last_updated_at),
        order.updated,
      );
      const date = changeTime(
        Date.now(),
        current.lastUpdatedAt.getTime(),
        latest,
      );
      const time = date.getTime();
      const version = advance(current.version);
      const unlink = unlinkMembers(id, members, order.tail, time);
      return {
        kind: "change",
        preconditions: [...unchanged(current), order.guard, ...unlink.guards],
        writes: [
          unlink.write,
          {
            statement: sql`UPDATE categories SET deleted_at=${time},last_updated_at=${time},version=${version}
            WHERE id=${id} AND deleted_at IS NULL AND version=${current.version}`,
            expectedChanges: 1,
          },
          order.bump(time),
        ],
        audit: { action: "category.deleted", resourceId: id },
        postconditions: [
          state({
            ...current,
            deletedAt: date,
            lastUpdatedAt: date,
            version,
            productCount: 0,
          }),
          order.result(time),
          ...unlink.results,
        ],
        response: null,
      };
    },
  );
  return { create, edit, remove };
}
