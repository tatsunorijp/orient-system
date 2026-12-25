import { expect, test } from "vitest";
import { z } from "zod";
import {
  credentials,
  editMe,
  editUser,
  sessionResponse,
} from "../packages/contracts/access.ts";
import { openapi } from "../packages/contracts/openapi.ts";
import {
  create,
  current,
  me,
  password,
  request,
  signIn,
  target,
} from "./harness.ts";

type Operation = {
  responses: Record<
    number,
    {
      headers: Record<string, unknown>;
      content: { "application/json": { schema: z.core.JSONSchema.JSONSchema } };
    }
  >;
};

async function check(
  operation: Operation,
  result: Awaited<ReturnType<typeof request>>,
  status: number,
) {
  expect(result.status).toBe(status);
  const documented = operation.responses[status];
  expect(documented).toBeDefined();
  for (const name of Object.keys(documented.headers))
    expect(result.headers.has(name), name).toBe(true);
  expect(result.headers.get("content-type")).toMatch(/^application\/json/);
  expect(result.headers.get("cache-control")).toBe("no-store");
  expect(result.headers.get("x-content-type-options")).toBe("nosniff");
  z.uuid().parse(result.headers.get("x-request-id"));
  const schema = documented.content["application/json"].schema;
  return z.fromJSONSchema(schema).parse(await result.json());
}

test("Worker responses match the generated contract for all five operations", async () => {
  const { email, id } = await create("contract", "admin");
  const paths = openapi.paths;
  const login = paths[signIn].post;
  const logout = paths["/api/auth/sign-out"].post;
  const session = paths[current].get;
  const self = paths[me].patch;
  const edit = paths["/api/v1/admin/users/{id}"].patch;
  expect(login.security).toEqual([]);
  expect(openapi.security).toEqual([{ session: [] }]);
  const input = { email: `  ${email.toUpperCase()}  `, password };
  const schema = login.requestBody.content["application/json"].schema;
  const body = z.fromJSONSchema(schema);
  expect(body.safeParse(input).success).toBe(true);
  expect(body.safeParse({ ...input, role: "admin" }).success).toBe(false);
  await check(
    login,
    await request(signIn, "POST", { ...input, role: "admin" }),
    422,
  );
  await check(
    login,
    await request(signIn, "POST", { email, password: "wrong" }),
    401,
  );
  const result = await request(signIn, "POST", input);
  const signedIn = await check(login, result, 200);
  const cookie = result.headers.get("set-cookie")!.split(";")[0];
  expect(cookie.split("=")[0]).toBe(
    openapi.components.securitySchemes.session.name,
  );
  const active = await request(current, "GET", undefined, cookie);
  expect(
    active.headers.get("access-control-expose-headers")?.split(/,\s*/),
  ).toEqual(["X-Request-Id", "Retry-After"]);
  const lookup = sessionResponse.parse(await check(session, active, 200));
  expect(signedIn).toEqual({ redirect: false, data: lookup.data });
  const padded = { name: `\t${"a".repeat(120)}  ` };
  const edited = await request(me, "PATCH", padded, cookie);
  expect(await edited.clone().json()).toMatchObject({
    data: { name: padded.name.trim() },
  });
  await check(self, edited, 200);
  await check(
    edit,
    await request(target(id), "PATCH", { name: "Admin" }, cookie),
    200,
  );
  const signedOut = await request(
    "/api/auth/sign-out",
    "POST",
    undefined,
    cookie,
  );
  await check(logout, signedOut, 200);
  expect(signedOut.headers.get("set-cookie")).toContain("Max-Age=0");
  await check(session, await request(current, "GET", undefined, cookie), 401);
  await check(
    logout,
    await request("/api/auth/sign-out", "POST", undefined, cookie),
    401,
  );
});

test("request schemas accept raw values before normalization and retain validation limits", () => {
  const paths = openapi.paths;
  const login = z.fromJSONSchema(
    paths[signIn].post.requestBody.content["application/json"].schema,
  );
  for (const email of [
    "  Staff@EXAMPLE.COM  ",
    "invalid",
    "a".repeat(243) + "@example.com",
  ]) {
    const input = { email, password };
    expect(login.safeParse(input).success).toBe(
      credentials.safeParse(input).success,
    );
  }
  for (const [operation, runtime] of [
    [paths[me].patch, editMe],
    [paths["/api/v1/admin/users/{id}"].patch, editUser],
  ] as const) {
    const input = z.fromJSONSchema(
      operation.requestBody.content["application/json"].schema,
    );
    for (const name of [
      "\t" + "a".repeat(120) + "  ",
      "a".repeat(121),
      "  ",
      "A\nB",
    ]) {
      expect(input.safeParse({ name }).success).toBe(
        runtime.safeParse({ name }).success,
      );
    }
    expect(
      operation.responses[200].content["application/json"].schema,
    ).toMatchObject({
      properties: {
        data: {
          properties: {
            name: { maxLength: 120 },
            email: { format: "email", maxLength: 254 },
          },
        },
      },
    });
  }
});
