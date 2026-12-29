import { ApiError } from "./transport";

const collection = "/api/v1/admin/categories";
// Catalog preflight uses Zod 4.6.7 UUID validation before lowercasing.
// Unlike Access, it accepts the special Max value only in lowercase.
const catalogId =
  /^(?:[\da-fA-F]{8}-[\da-fA-F]{4}-[1-8][\da-fA-F]{3}-[89abAB][\da-fA-F]{3}-[\da-fA-F]{12}|00000000-0000-0000-0000-000000000000|ffffffff-ffff-ffff-ffff-ffffffffffff)$/;

function item(path: string) {
  return (
    path.startsWith(collection + "/") &&
    catalogId.test(path.slice(collection.length + 1))
  );
}
type ItemPath = `${typeof collection}/${string}`;

interface Options {
  timeoutMs?: number;
  headers?: never;
}

export type JsonWrite<T> = Options & {
  decode: (body: unknown) => T | undefined;
  query?: never;
} & (
    | { method: "POST"; path: typeof collection; json: Record<string, unknown> }
    | {
        method: "PATCH";
        path: ItemPath;
        json: Record<string, unknown> & { expectedVersion: number };
      }
  );

export type DeleteWrite = Options & {
  method: "DELETE";
  path: ItemPath;
  query: { expectedVersion: number | readonly [number] };
  json?: never;
  decode: "empty";
};

export type KeyedWrite<T> = JsonWrite<T> | DeleteWrite;

export interface PreparedWrite<T> {
  readonly method: KeyedWrite<T>["method"];
  readonly send: (signal: AbortSignal) => Promise<T>;
}

// Only these versioned HTTP contracts support keyed delivery. The feature
// owns draft validation and the strict decoder for the success document.
export function successStatus<T>(write: KeyedWrite<T>) {
  const { method, path, query, json, decode } = write;
  if ("headers" in write || typeof path !== "string")
    throw new ApiError("request");
  if (method === "DELETE") {
    const value = query?.expectedVersion;
    const version =
      Array.isArray(value) && value.length === 1 ? value[0] : value;
    if (
      item(path) &&
      json === undefined &&
      decode === "empty" &&
      query &&
      Object.keys(query).length === 1 &&
      Object.hasOwn(query, "expectedVersion") &&
      Number.isSafeInteger(version) &&
      version > 0
    )
      return 204;
  } else if (query === undefined && json && typeof decode === "function") {
    if (method === "POST" && path === collection) return 201;
    if (
      method === "PATCH" &&
      item(path) &&
      Number.isSafeInteger(json.expectedVersion) &&
      json.expectedVersion > 0
    )
      return 200;
  }
  throw new ApiError("request");
}
