import { OperationFailure } from "../../../shared/failure.ts";

const encoder = new TextEncoder();

// Split only between tuples. Include both brackets and every comma in
// the executor's per-string UTF-8 budget.
export function tupleChunks<T>(rows: T[], project: (row: T) => unknown[]) {
  const chunks: { json: string; count: number }[] = [];
  let count = 0;
  let current = "[",
    bytes = 2;
  for (const member of rows) {
    const tuple = JSON.stringify(project(member));
    const size = encoder.encode(tuple).length;
    if (size + 2 > 65536) throw new OperationFailure("database");
    if (bytes + size + 1 > 65536) {
      chunks.push({ json: current + "]", count });
      count = 0;
      current = "[";
      bytes = 2;
    }
    if (bytes > 2) {
      current += ",";
      bytes++;
    }
    count++;
    current += tuple;
    bytes += size;
  }
  if (bytes > 2) chunks.push({ json: current + "]", count });
  return chunks;
}
