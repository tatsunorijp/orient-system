import { expect, test } from "vitest";
import { decodeSession } from "./session";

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
const expiresAt = new Date(Date.now() + 60000).toISOString();

test("accepts all documented roles and nullable last login", () => {
  for (const role of ["owner", "admin", "user"]) {
    const data = {
      user: {
        ...user,
        role,
        lastLoginAt: role === "user" ? null : user.lastLoginAt,
      },
      expiresAt,
    };
    expect(decodeSession({ data })).toEqual(data);
  }
});

test("checks every required user field, UTC date and envelope before granting access", () => {
  for (const key of Object.keys(user)) {
    const incomplete = Object.fromEntries(
      Object.entries(user).filter(([field]) => field !== key),
    );
    expect(
      decodeSession({ data: { user: incomplete, expiresAt } }),
    ).toBeUndefined();
  }
  for (const invalid of [
    { id: "invalid" },
    { role: "Owner" },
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
  ]) {
    expect(
      decodeSession({ data: { user: { ...user, ...invalid }, expiresAt } }),
    ).toBeUndefined();
  }
  for (const value of [
    null,
    {},
    { user, expiresAt },
    { data: { user } },
    { data: { user, expiresAt: "2030-02-30T00:00:00Z" } },
    { data: { user, expiresAt: new Date(0).toISOString() } },
    { data: { user, expiresAt }, extra: true },
  ]) {
    expect(decodeSession(value)).toBeUndefined();
  }
});
