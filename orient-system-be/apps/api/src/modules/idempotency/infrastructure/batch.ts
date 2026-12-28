import type { SQL } from "drizzle-orm";
import { SQLiteSyncDialect } from "drizzle-orm/sqlite-core";
import { OperationFailure } from "../../../shared/failure.ts";

const dialect = new SQLiteSyncDialect();
const encoder = new TextEncoder();

// Local ceilings, including executor-generated SQL. D1 also enforces 100
// bindings per statement. See decision 005 for units and platform limits.
export const maxStatements = 64;
const maxSqlBytes = 16_000;
const maxParameters = 100;
const maxStringBytes = 64 * 1024;
const maxStatementStringBytes = 128 * 1024;
const maxBatchSqlBytes = 128 * 1024;
const maxBatchParameters = 1024;
const maxBatchStringBytes = 512 * 1024;

function bytes(text: string, limit: number) {
  if (text.length > limit) throw new OperationFailure("database");
  const size = encoder.encode(text).length;
  if (size > limit) throw new OperationFailure("database");
  return size;
}

export function prepare(db: D1Database, statements: readonly SQL[]) {
  if (statements.length > maxStatements) throw new OperationFailure("database");
  let sqlBytes = 0,
    parameters = 0,
    stringBytes = 0;
  return statements.map((statement) => {
    const query = dialect.sqlToQuery(statement);
    sqlBytes += bytes(query.sql, maxSqlBytes);
    parameters += query.params.length;
    if (
      query.params.length > maxParameters ||
      parameters > maxBatchParameters ||
      sqlBytes > maxBatchSqlBytes
    )
      throw new OperationFailure("database");
    let size = 0;
    for (const value of query.params) {
      if (value === null || Number.isFinite(value)) continue;
      if (typeof value !== "string") throw new OperationFailure("database");
      size += bytes(value, maxStringBytes);
      if (size > maxStatementStringBytes)
        throw new OperationFailure("database");
    }
    stringBytes += size;
    if (stringBytes > maxBatchStringBytes)
      throw new OperationFailure("database");
    return db.prepare(query.sql).bind(...query.params);
  });
}
