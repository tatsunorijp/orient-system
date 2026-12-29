import { describe, expect, test } from "vitest";
import { decodeSession, decodeSignIn, decodeSignOut } from "./session";

const user = {
  id: "38438c9b-8896-4dfb-8bfa-d591e444da27",
  name: "Test User",
  email: "example@example.org",
  role: "owner",
  isActive: true,
  lastLoginAt: "2024-02-29T00:00:00.000Z",
  createdAt: "2023-01-01T01:02:03Z",
  updatedAt: "2023-01-01T01:02:03Z",
};
const expiresAt = new Date(Date.now() + 3600000).toISOString();
const data = { user, expiresAt };

describe.each([
  { endpoint: "lookup", decode: decodeSession, envelope: {} },
  { endpoint: "sign-in", decode: decodeSignIn, envelope: { redirect: false } },
])("$endpoint session contract", ({ decode, envelope }) => {
  test("preserves Access UUID casing including uppercase Max", () => {
    for (const id of [
      user.id.toUpperCase(),
      "FFFFFFFF-FFFF-FFFF-FFFF-FFFFFFFFFFFF",
    ]) {
      const payload = { user: { ...user, id }, expiresAt };
      expect(decode({ ...envelope, data: payload })).toEqual(payload);
    }
  });

  test("accepts all roles and nullable last login", () => {
    for (const role of ["owner", "admin", "user"]) {
      const payload = {
        user: {
          ...user,
          role,
          lastLoginAt: role === "user" ? null : user.lastLoginAt,
        },
        expiresAt,
      };
      expect(decode({ ...envelope, data: payload })).toEqual(payload);
    }
  });

  test("rejects missing or unexpected fields at every level", () => {
    for (const key of Object.keys(user)) {
      const incomplete = Object.fromEntries(
        Object.entries(user).filter(([field]) => field !== key),
      );
      expect(
        decode({ ...envelope, data: { user: incomplete, expiresAt } }),
      ).toBeUndefined();
    }
    for (const value of [
      null,
      [],
      {},
      data,
      envelope,
      { ...envelope, data, token: "unexpected" },
      ...[
        null,
        [],
        {},
        { user },
        { expiresAt },
        { ...data, sessionId: "unexpected" },
      ].map((data) => ({ ...envelope, data })),
    ])
      expect(decode(value)).toBeUndefined();
  });

  test("requires a valid active profile and real UTC timestamps", () => {
    for (const invalid of [
      { id: "invalid" },
      { role: "Owner" },
      { role: "manager" },
      { isActive: 1 },
      { isActive: false },
      { name: " " },
      { name: "bad\nname" },
      { name: "x".repeat(121) },
      { email: "invalid" },
      { lastLoginAt: false },
      { lastLoginAt: "2025-02-29T00:00:00Z" },
      { createdAt: "2023-01-01T00:00:00+00:00" },
      { updatedAt: "2023-01-01T24:00:00Z" },
      { claims: [] },
    ])
      expect(
        decode({
          ...envelope,
          data: { user: { ...user, ...invalid }, expiresAt },
        }),
      ).toBeUndefined();
    for (const value of [
      null,
      0,
      "2030-02-30T00:00:00Z",
      "2030-12-31",
      new Date(0).toISOString(),
      new Date().toISOString(),
    ])
      expect(
        decode({ ...envelope, data: { user, expiresAt: value } }),
      ).toBeUndefined();
  });
});

test("only sign-in accepts redirect and it must be explicitly false", () => {
  expect(decodeSession({ data, redirect: false })).toBeUndefined();
  expect(decodeSignIn({ data })).toBeUndefined();
  for (const redirect of [undefined, null, 0, "false", true, "/dashboard"])
    expect(decodeSignIn({ data, redirect })).toBeUndefined();
});

test("accepts only the exact sign-out success envelope", () => {
  expect(decodeSignOut({ success: true })).toBe(true);
  for (const value of [
    null,
    true,
    {},
    [],
    { success: 1 },
    { success: "true" },
    { success: false },
    { success: true, token: "unexpected" },
  ]) {
    expect(decodeSignOut(value)).toBeUndefined();
  }
});
