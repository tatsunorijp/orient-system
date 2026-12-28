import { sql } from "drizzle-orm";
import { z } from "zod";
import { findSession } from "../apps/api/src/modules/access/infrastructure/session.ts";
import {
  createD1Write,
  type Operation,
  type WriteContext,
  type WritePlan,
} from "../apps/api/src/modules/idempotency/index.ts";
import { parseKey } from "../apps/api/src/modules/idempotency/domain/request.ts";
import { db } from "./harness.ts";

export const operation = {
  name: "test.stock.increment.v1",
  method: "PATCH",
  status: 200,
  roles: ["owner", "admin"],
  accepts: (value: unknown) =>
    z
      .strictObject({
        data: z.strictObject({
          id: z.uuid(),
          stock: z.int(),
          version: z.int(),
          updated: z.int(),
        }),
      })
      .safeParse(value).success,
} as const satisfies Operation;

export async function actor(database = db, id: string = crypto.randomUUID()) {
  const token = crypto.randomUUID(),
    now = Date.now();
  await database.batch([
    database
      .prepare(
        "INSERT INTO auth_users (id,name,email,created_at,updated_at) VALUES (?,'Pat',?,?,?)",
      )
      .bind(id, id + "@example.com", now, now),
    database
      .prepare(
        "INSERT INTO staff_users (id,auth_subject,name,role,created_at,updated_at) VALUES (?,?,'Pat','admin',?,?)",
      )
      .bind(id, id, now, now),
    database
      .prepare(
        "INSERT INTO auth_sessions(id,user_id,token,access_version,expires_at,created_at,updated_at) VALUES (?,?,?,0,?,?,?)",
      )
      .bind(crypto.randomUUID(), id, token, now + 604800000, now, now),
  ]);
  return (await findSession(database, token))!;
}

export async function fixture(database = db, actorId?: string) {
  const context: WriteContext = {
    actor: await actor(database, actorId),
    key: parseKey(crypto.randomUUID()),
    requestId: crypto.randomUUID(),
  };
  const id = crypto.randomUUID();
  await database.batch([
    database
      .prepare(
        "INSERT INTO products(id,name,normalized_name,sort_order,created_at,last_updated_at) VALUES (?,'Tea','tea',100,100,100)",
      )
      .bind(id),
    database
      .prepare("INSERT INTO product_inventory VALUES (?,1,'kg',1000,NULL)")
      .bind(id),
  ]);
  const input = {
    path: { id },
    query: {},
    body: { amount: 250, expectedVersion: 1 },
  };
  const state = async () => ({
    product: await database
      .prepare(
        "SELECT version,last_updated_at,stock_quantity_scaled FROM products JOIN product_inventory ON product_id=id WHERE id=?",
      )
      .bind(id)
      .first(),
    audits: (
      await database
        .prepare("SELECT * FROM audit_logs WHERE resource_id=?")
        .bind(id)
        .all()
    ).results,
    records: (
      await database
        .prepare("SELECT * FROM idempotency_records WHERE key=?")
        .bind(context.key)
        .all()
    ).results,
  });
  return { id, context, input, state };
}

export type Input = {
  path: { id: string };
  query: object;
  body: { amount: number; expectedVersion: number };
};
export type Plan = (input: Input) => Promise<WritePlan>;
export const adapter = (
  plan: Plan = increment(),
  op: Operation = operation,
  database = db,
) => createD1Write<Input>(database, op, plan);

// Guard every pre-read dependency. The stock write happens first so a stale
// product version must undo a successful increment, even with no SQL error.
export function increment(database = db): Plan {
  return async ({ path: { id }, body: { amount, expectedVersion } }) => {
    const row = await database
      .prepare(
        "SELECT stock_quantity_scaled AS stock,last_updated_at AS updated FROM product_inventory JOIN products ON id=product_id WHERE id=?",
      )
      .bind(id)
      .first<{ stock: number; updated: number }>();
    if (!row) return { kind: "rejected", error: new Error("Missing product") };
    const { stock, updated } = row;
    const audit = { action: "test.increment", resourceId: id };
    if (!amount)
      return {
        kind: "noop",
        preconditions: [
          {
            reason: "VERSION_MISMATCH",
            condition: sql`EXISTS(SELECT 1 FROM products JOIN product_inventory ON id=product_id
            WHERE id=${id} AND deleted_at IS NULL AND version=${expectedVersion}
              AND stock_quantity_scaled=${stock} AND last_updated_at=${updated})`,
          },
        ],
        response: { data: { id, version: expectedVersion, stock, updated } },
      };
    const next = Date.now();
    return {
      kind: "change",
      audit,
      preconditions: [
        {
          reason: "REFERENCE_CHANGED",
          condition: sql`EXISTS(SELECT 1 FROM products WHERE id=${id} AND deleted_at IS NULL)`,
        },
      ],
      writes: [
        {
          statement: sql`UPDATE product_inventory SET stock_quantity_scaled=stock_quantity_scaled+${amount}
            WHERE product_id=${id} AND stock_quantity_scaled=${stock}`,
          expectedChanges: 1,
        },
        {
          statement: sql`UPDATE products SET version=version+1,last_updated_at=${next}
            WHERE id=${id} AND version=${expectedVersion} AND last_updated_at=${updated}`,
          expectedChanges: 1,
        },
      ],
      postconditions: [
        sql`EXISTS(SELECT 1 FROM products JOIN product_inventory ON id=product_id
          WHERE id=${id} AND deleted_at IS NULL AND version=${expectedVersion + 1}
            AND stock_quantity_scaled=${stock + amount} AND last_updated_at=${next})`,
      ],
      response: {
        data: {
          id,
          version: expectedVersion + 1,
          stock: stock + amount,
          updated: next,
        },
      },
    };
  };
}

export function barrier() {
  let release!: () => void;
  const ready = new Promise<void>((resolve) => {
    release = resolve;
  });
  let count = 0;
  return async (input: Input) => {
    const plan = await increment()(input);
    if (++count === 2) release();
    await ready;
    return plan;
  };
}
