import {
  IdempotencyError,
  type Operation,
  type SemanticInput,
} from "./request.ts";

const encoder = new TextEncoder();
const limit = 64 * 1024;

function invalid(): never {
  throw new IdempotencyError("VALIDATION_ERROR");
}

// Serialize directly: assigning sorted keys to an object would treat __proto__
// specially and JSON.stringify would reorder integer-like property names.
function canonical(value: unknown) {
  const ancestors = new Set<object>();
  let remaining = limit;
  function emit(text: string) {
    if (
      text.length > remaining ||
      (remaining -= encoder.encode(text).length) < 0
    )
      invalid();
    return text;
  }
  function quote(text: string) {
    if (text.length > remaining) invalid();
    return emit(JSON.stringify(text));
  }
  function visit(item: unknown, depth: number): string {
    if (depth > 32) invalid();
    if (typeof item === "string") return quote(item);
    if (item === null || typeof item === "boolean" || Number.isFinite(item))
      return emit(JSON.stringify(item));
    if (typeof item !== "object" || ancestors.has(item)) invalid();
    ancestors.add(item);
    const array = Array.isArray(item);
    const prototype = Object.getPrototypeOf(item);
    if (
      array
        ? prototype !== Array.prototype
        : prototype !== Object.prototype && prototype !== null
    )
      invalid();
    const keys = Object.keys(item);
    if (
      keys.length > remaining ||
      Reflect.ownKeys(item).length !== keys.length + Number(array) ||
      (array && keys.length !== item.length)
    )
      invalid();

    const parts = [emit(array ? "[" : "{")];
    if (!array) keys.sort();
    for (const [index, key] of keys.entries()) {
      const descriptor = Object.getOwnPropertyDescriptor(item, key)!;
      if (!("value" in descriptor) || (array && key !== String(index)))
        invalid();
      if (index) parts.push(emit(","));
      if (!array) parts.push(quote(key), emit(":"));
      parts.push(visit(descriptor.value, depth + 1));
    }
    ancestors.delete(item);
    return parts.join("") + emit(array ? "]" : "}");
  }
  return visit(value, 0);
}

export async function identify<Input extends SemanticInput>(
  { name, method }: Operation,
  { path, query, body }: Input,
) {
  const text = canonical({
    format: 1,
    operation: name,
    method,
    path,
    query,
    body,
  });
  const digest = await crypto.subtle.digest("SHA-256", encoder.encode(text));
  const hash = Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
  // Plan from the exact validated JSON hashed above. No reference to mutable
  // caller input or extra, unhashed fields crosses the asynchronous lookup.
  const saved: Pick<Input, keyof SemanticInput> = JSON.parse(text);
  return {
    hash,
    input: { path: saved.path, query: saved.query, body: saved.body } as Pick<
      Input,
      keyof SemanticInput
    >,
  };
}
