import {
  catalogId,
  orderPath,
  validMenuOrder,
  type MenuOrder,
  categoriesPath,
  productsPath,
  mediaPath,
  isMediaPath,
  isMediaType,
  maxMediaBytes,
} from "./catalog";
import { ApiError } from "./transport";

type Collection = typeof categoriesPath | typeof productsPath;
type ItemPath = `${Collection}/${string}`;
function item(path: string) {
  return [categoriesPath, productsPath].some(
    (collection) =>
      path.startsWith(collection + "/") &&
      catalogId.test(path.slice(collection.length + 1)),
  );
}
interface Options {
  timeoutMs?: number;
  headers?: never;
}
export type JsonWrite<T> = Options & {
  decode: (body: unknown) => T | undefined;
  query?: never;
  file?: never;
} & (
    | { method: "PATCH"; path: typeof orderPath; json: MenuOrder }
    | { method: "POST"; path: Collection; json: Record<string, unknown> }
    | {
        method: "PATCH";
        path: ItemPath;
        json: Record<string, unknown> & { expectedVersion: number };
      }
  );
export type UploadWrite<T> = Options & {
  method: "POST";
  path: typeof mediaPath;
  file: Blob;
  json?: never;
  query?: never;
  decode: (body: unknown) => T | undefined;
};
export type DeleteWrite = Options & {
  method: "DELETE";
  json?: never;
  file?: never;
  decode: "empty";
} & (
    | { path: ItemPath; query: { expectedVersion: number | readonly [number] } }
    | { path: `${typeof mediaPath}/${string}`; query?: never }
  );
export type KeyedWrite<T> = JsonWrite<T> | UploadWrite<T> | DeleteWrite;
export interface PreparedWrite<T> {
  readonly method: KeyedWrite<T>["method"];
  readonly resource: "category" | "product" | "media" | "menu";
  readonly send: (signal: AbortSignal) => Promise<T>;
}

export function successStatus<T>(write: KeyedWrite<T>) {
  const { method, path, query, json, decode, file } = write;
  if ("headers" in write || typeof path !== "string" || "body" in write)
    throw new ApiError("request");
  if (
    method === "DELETE" &&
    json === undefined &&
    file === undefined &&
    decode === "empty"
  ) {
    if (isMediaPath(path) && query === undefined) return 204;
    const value = query?.expectedVersion;
    const version =
      Array.isArray(value) && value.length === 1 ? value[0] : value;
    if (
      item(path) &&
      query &&
      Object.keys(query).length === 1 &&
      Object.hasOwn(query, "expectedVersion") &&
      Number.isSafeInteger(version) &&
      version > 0
    )
      return 204;
  } else if (query === undefined && typeof decode === "function") {
    if (
      method === "POST" &&
      path === mediaPath &&
      json === undefined &&
      file instanceof Blob &&
      file.size > 0 &&
      file.size <= maxMediaBytes &&
      isMediaType(file.type)
    )
      return 201;
    if (file === undefined && json) {
      if (
        method === "POST" &&
        (path === categoriesPath || path === productsPath)
      )
        return 201;
      if (method === "PATCH" && path === orderPath && validMenuOrder(json))
        return 200;
      if (
        method === "PATCH" &&
        path !== orderPath &&
        item(path) &&
        Number.isSafeInteger(json.expectedVersion) &&
        json.expectedVersion > 0
      )
        return 200;
    }
  }
  throw new ApiError("request");
}
