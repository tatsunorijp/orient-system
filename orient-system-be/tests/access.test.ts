import { recover } from "../apps/api/src/modules/access/application/accounts.ts";
import { describe, test, expect, vi } from "vitest";
import {
  editUser,
  email,
  password,
  role,
  type UserRole,
} from "../packages/contracts/access.ts";
import { openapi } from "../packages/contracts/openapi.ts";
import { checkTarget, selection } from "../infrastructure/scripts/target.ts";
import { editProfile } from "../apps/api/src/modules/access/application/edit.ts";
import {
  policy,
  requireActive,
  type ActorContext,
} from "../apps/api/src/modules/access/domain/policy.ts";

function actor(role: UserRole): ActorContext {
  const time = new Date(0);
  return {
    expiresAt: 1000,
    sessionId: "session",
    user: {
      id: crypto.randomUUID(),
      role,
      name: "Demo",
      email: "demo@example.com",
      createdAt: time,
      updatedAt: time,
      lastLoginAt: null,
      isActive: true,
    },
  };
}

test("absolute deadline is exclusive down to the millisecond", () => {
  const active = actor("admin");
  expect(requireActive(active, 999)).toBe(active);
  for (const time of [1000, 1001])
    expect(() => requireActive(active, time)).toThrow("SESSION_EXPIRED");
  active.user.isActive = false;
  expect(() => requireActive(active, 999)).toThrow("UNAUTHENTICATED");
  expect(() => requireActive(null, 999)).toThrow("UNAUTHENTICATED");
});

test.each(role.options)(
  "policy for %s always separates self edits from administration",
  async (role) => {
    const current = actor(role);
    const profiles = { update: vi.fn().mockResolvedValue(current.user) };
    const edit = (id: string) =>
      editProfile(profiles, policy, current, id, { name: "New" }, "request");
    await edit("me");
    expect(profiles.update).toHaveBeenCalledWith(
      current,
      current.user.id,
      { name: "New" },
      false,
      "request",
    );
    expect(() =>
      editProfile(
        profiles,
        policy,
        current,
        "me",
        { role: "owner" },
        "request",
      ),
    ).toThrow("FORBIDDEN");
    if (role === "user")
      expect(() => edit(current.user.id)).toThrow("FORBIDDEN");
    else await edit(crypto.randomUUID());
    expect(profiles.update).toHaveBeenCalledTimes(role === "user" ? 1 : 2);
  },
);

test("credentials and patch schemas preserve intended input", () => {
  expect(email.parse(" Demo.Tag+FOOD@EXAMPLE.COM ")).toBe(
    "demo.tag+food@example.com",
  );
  for (const value of ["abcdef", "000000", "  hi  ", "a".repeat(128)])
    expect(password.parse(value)).toBe(value);
  for (const value of ["12345", "a".repeat(129), "🍣🍣🍣"])
    expect(password.safeParse(value).success).toBe(false);
  expect(editUser.parse({ isActive: false })).toEqual({ isActive: false });
  expect(editUser.safeParse({ name: "Alex", tenantId: "other" }).success).toBe(
    false,
  );
});

test("OpenAPI documents the closed DTOs, cookie and conflict codes", () => {
  expect(openapi.openapi).toBe("3.1.0");
  expect(openapi.components.securitySchemes.session.in).toBe("cookie");
  const edit = openapi.paths["/api/v1/admin/users/{id}"].patch;
  expect(edit.requestBody.content["application/json"].schema).toMatchObject({
    minProperties: 1,
    additionalProperties: false,
  });
  expect(edit.responses).toMatchObject({
    409: {
      content: {
        "application/json": {
          schema: {
            properties: {
              error: {
                properties: {
                  code: {
                    enum: expect.arrayContaining([
                      "LAST_OWNER",
                      "ACCOUNT_LOCKED",
                    ]),
                  },
                },
              },
            },
          },
        },
      },
    },
  });
  expect(JSON.stringify(openapi)).not.toMatch(
    /authSubject|failedLoginAttempts|lockedAt|accessVersion|passwordHash/,
  );
  for (const path of Object.values(openapi.paths)) {
    const operation = Object.values(path)[0];
    expect(JSON.stringify(operation.responses)).not.toContain('"password"');
  }
});

describe("operator safeguards", () => {
  const args = ["--instance", "demo", "--env", "local"];
  const local = selection(args);
  const db = {
    binding: "DB",
    database_name: "demo-local",
    database_id: crypto.randomUUID(),
  };
  const config = {
    vars: { INSTANCE: "demo", ENVIRONMENT: "local", CURRENCY: "PYG" },
    r2_buckets: [{ binding: "MEDIA", bucket_name: "orient-demo-local-media" }],
    d1_databases: [db],
  };
  test("requires explicit selection, rejects path traversal and command line secrets", () => {
    for (const input of [
      [],
      args.slice(0, 2),
      [...args, "--password", "abc"],
      ["--env", "local", "--instance", "../test"],
    ])
      expect(() => selection(input)).toThrow();
  });
  test("rejects mismatched installations, remote bindings and preview overrides", () => {
    expect(checkTarget(local, config).database_id).toBe(db.database_id);
    for (const change of [
      { bucket_name: "orient-other-local-media" },
      { remote: true },
      { preview_bucket_name: "shared" },
      { binding: "BUCKET" },
    ]) {
      expect(() =>
        checkTarget(local, {
          ...config,
          r2_buckets: [{ ...config.r2_buckets[0], ...change }],
        }),
      ).toThrow();
    }
    expect(() =>
      checkTarget({ ...local, instance: "other" }, config),
    ).toThrow();
    expect(() =>
      checkTarget({ ...local, env: "production" }, config),
    ).toThrow();
    for (const override of [
      { remote: true },
      { preview_database_id: db.database_id },
      { binding: "ALT" },
    ])
      expect(() =>
        checkTarget(local, {
          ...config,
          d1_databases: [{ ...db, ...override }],
        }),
      ).toThrow();
  });
  test("remote selection requires the matching account and explicit remote D1", () => {
    const production = { ...local, env: "production" as const };
    const account = "a".repeat(32);
    const remote = {
      ...config,
      account_id: account,
      vars: { ...config.vars, ENVIRONMENT: "production" },
      d1_databases: [{ ...db, remote: true }],
    };
    expect(() => checkTarget(production, remote, "b".repeat(32))).toThrow();
    expect(() =>
      checkTarget(production, { ...remote, d1_databases: [db] }, account),
    ).toThrow();
    expect(checkTarget(production, remote, account).remote).toBe(true);
  });
});

test("recovery refuses to confirm unverified credentials or incomplete revocation", async () => {
  const before = {
    id: "profile",
    accessVersion: 2,
    failedLoginAttempts: 10,
    lockedAt: new Date(0),
    isActive: false,
  };
  const after = {
    ...before,
    accessVersion: 3,
    failedLoginAttempts: 0,
    lockedAt: null,
    isActive: true,
  };
  const result = {
    before,
    after,
    sessions: 0,
    verified: true,
    auditId: "operation",
  };
  for (const change of [
    { verified: false },
    { sessions: 1 },
    { auditId: null },
    { after: before },
  ]) {
    const accounts = {
      replaceCredential: async () => ({ ...result, ...change }),
    };
    await expect(
      recover(accounts, { email: "staff@example.com", password: "abcdef" }),
    ).rejects.toThrow("Recovery verification failed");
  }
});
