import { expect, test } from "vitest";
import {
  createCategoryInput,
  updateCategoryInput,
} from "../packages/contracts/catalog.ts";
import {
  parseKey,
  retention,
  type Operation,
} from "../apps/api/src/modules/idempotency/domain/request.ts";
import { identify } from "../apps/api/src/modules/idempotency/domain/fingerprint.ts";
import { snapshot } from "../apps/api/src/modules/idempotency/infrastructure/snapshot.ts";

const operation = {
  name: "test.item.v1",
  method: "PATCH",
  roles: ["admin"],
  status: 200,
  accepts: (value: unknown) => Object.keys(value as object).join() === "data",
} as const satisfies Operation;
const key = "aaaabbbb-cccc-4ddd-8eee-aaaaaaaaaaaa";
test("one required UUID, no whitespace, joined duplicates or fallback", () => {
  expect(parseKey(key.toUpperCase())).toBe(key);
  expect(() => parseKey(null)).toThrow("IDEMPOTENCY_KEY_REQUIRED");
  const headers = new Headers({ "idempotency-key": key });
  headers.append("Idempotency-Key", key);
  for (const value of [
    "",
    "   ",
    " " + key,
    key + "\n",
    key.replace("4ddd", "0ddd"),
    key.replace("8eee", "7eee"),
    "a".repeat(100000),
    headers.get("Idempotency-Key"),
  ]) {
    expect(() => parseKey(value)).toThrow("INVALID_IDEMPOTENCY_KEY");
  }
});

test("versioned operation and 24 hour to 30 day safe integer policy", () => {
  expect(retention(operation)).toBe(86400000);
  expect(retention({ ...operation, retentionMs: 2592000000 })).toBe(2592000000);
  for (const retentionMs of [
    0,
    86399999,
    86400000.1,
    NaN,
    Infinity,
    2592000001,
  ])
    expect(() => retention({ ...operation, retentionMs })).toThrow(RangeError);
  for (const name of [
    "",
    "test.v0",
    "item",
    "POST /admin/users",
    "test..v1",
    "x".repeat(98) + ".v1",
  ])
    expect(() => retention({ ...operation, name })).toThrow(RangeError);
});

const input = {
  path: { id: "item" },
  query: { version: 1 },
  body: { z: 1, a: [false, null, 0, "茶"] },
};
const fingerprint = async (
  op: Operation,
  input: Parameters<typeof identify>[1],
) => (await identify(op, input)).hash;
const hash = (body: unknown) => fingerprint(operation, { ...input, body });

test("format 1 UTF-8 vector, sorted nested keys, special names and no mutation", async () => {
  const original = structuredClone(input);
  const digest = await hash(input.body);
  expect(digest).toBe(
    "b0c2806823ba633c27fb0fe5587aae203e8bd10b0b448836a276a527f171745e",
  );
  expect(await hash({ a: [false, null, 0, "茶"], z: 1 })).toBe(digest);
  expect(input).toEqual(original);
  const special = JSON.parse('{"__proto__":{"b":1,"a":2},"constructor":0}');
  expect(await hash(special)).toBe(
    await hash({ constructor: 0, ["__proto__"]: { a: 2, b: 1 } }),
  );
  expect(await hash(special)).not.toBe(await hash({ constructor: 0 }));
  expect(Object.getPrototypeOf(special)).toBe(Object.prototype);
  expect(await hash([{ "10": 2, "2": 3 }])).toBe(
    await hash([{ "2": 3, "10": 2 }]),
  );
});

test("effect inputs remain distinct, create defaults normalize, patch omission stays distinct", async () => {
  const digests = await Promise.all([
    hash(input.body),
    hash({ a: [0, null, false, "茶"], z: 1 }),
    hash({ a: [false, null, 0, "茶"], z: 2 }),
    fingerprint({ ...operation, name: "test.item.v2" }, input),
    fingerprint({ ...operation, method: "POST" }, input),
    fingerprint(operation, { ...input, query: { version: 2 } }),
    fingerprint(operation, { ...input, path: { id: "other" } }),
    ...[
      null,
      {},
      { x: 0 },
      { x: false },
      { x: null },
      { expectedVersion: 1 },
      { expectedVersion: 2 },
      { expectedOrderVersion: 1 },
      { expectedOrderVersion: 2 },
    ].map(hash),
  ]);
  expect(new Set(digests).size).toBe(digests.length);
  const name = "Tea";
  expect(await hash(createCategoryInput.parse({ name: " Tea " }))).toBe(
    await hash(createCategoryInput.parse({ name, description: null })),
  );
  const patch = { name, expectedVersion: 1 };
  expect(await hash(updateCategoryInput.parse(patch))).not.toBe(
    await hash(updateCategoryInput.parse({ ...patch, description: null })),
  );
});

test("reject invalid or unbounded input before hashing, including ambiguous object and array shapes", async () => {
  const cycle: unknown[] = [];
  cycle.push(cycle);
  const getter = Object.defineProperty({}, "a", {
    enumerable: true,
    get() {
      throw new Error("never read");
    },
  });
  let deep: unknown = 0;
  for (let i = 0; i < 33; i++) deep = [deep];
  for (const invalid of [
    NaN,
    Infinity,
    -Infinity,
    1n,
    undefined,
    () => 1,
    Symbol(),
    cycle,
    new Date(),
    new Map(),
    new Uint8Array(),
    [undefined],
    Array(1),
    { x: undefined },
    { [Symbol()]: 0 },
    getter,
    deep,
    "a".repeat(65537),
    "界".repeat(22000),
    Array(100).fill("a".repeat(1000)),
  ])
    await expect(hash(invalid)).rejects.toThrow("VALIDATION_ERROR");
});

test("snapshots are bounded by UTF-8 bytes, status and the operation's allowlist", () => {
  const body = JSON.stringify({ data: "x".repeat(65525) });
  expect(body.length).toBe(65536);
  for (const status of [200, 201] as const)
    expect(snapshot({ ...operation, status }, status, body)).toEqual({
      status,
      body,
    });
  const empty = { ...operation, status: 204 } as const;
  expect(snapshot(empty, 204, null)).toEqual({ status: 204, body: null });
  expect(() => snapshot(empty, 204, "{}")).toThrow("contract_serialization");
  for (const status of [201, 202, 204, 400, "200"])
    expect(() => snapshot(operation, status, body)).toThrow(
      "contract_serialization",
    );
  for (const invalid of [
    null,
    0,
    "",
    "null",
    "[]",
    "{",
    "{}",
    '{"data":1,"token":"private"}',
    '{"data":1,"data":2}',
    body + "x",
    JSON.stringify({ data: "界".repeat(22000) }),
  ])
    expect(() => snapshot(operation, 200, invalid)).toThrow(
      "contract_serialization",
    );
});
