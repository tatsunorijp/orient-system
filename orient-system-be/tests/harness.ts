import { readFileSync, readdirSync } from "node:fs";
import { beforeAll, afterAll, expect } from "vitest";
import { createTestHarness } from "wrangler";
import { createAccount } from "../apps/api/src/modules/access/operator.ts";
import type { Bindings } from "../apps/api/src/env.ts";
import { sessionDTO, signInResponse } from "../packages/contracts/access.ts";

const origin = "https://manager.example.com",
  api = "https://api.example.com";
const secret = () => crypto.randomUUID() + crypto.randomUUID();
const server = createTestHarness({
  workers: [
    {
      configPath: "wrangler.json",
      vars: { API_ORIGIN: api, MANAGER_ORIGIN: origin },
      secrets: { BETTER_AUTH_SECRET: secret() },
    },
    {
      config: {
        name: "other",
        main: "apps/api/src/index.ts",
        compatibility_date: "2026-12-01",
        compatibility_flags: ["nodejs_compat"],
        r2_buckets: [
          { binding: "MEDIA", bucket_name: "orient-other-local-media" },
        ],
        d1_databases: [
          {
            binding: "DB",
            database_name: "other",
            database_id: crypto.randomUUID(),
          },
        ],
        vars: {
          API_ORIGIN: "https://other.example.com",
          MANAGER_ORIGIN: origin,
          BETTER_AUTH_SECRET: secret(),
          INSTANCE: "other",
          CURRENCY: "USD",
          ENVIRONMENT: "local",
        },
      },
    },
  ],
});
let db: D1Database, env: Bindings;
async function migrate(db: D1Database, start = 0, end?: number) {
  const dir = "packages/database/migrations";
  for (const file of readdirSync(dir)
    .filter((f) => f.endsWith(".sql"))
    .sort()
    .slice(start, end)) {
    const statements = readFileSync(dir + "/" + file, "utf8")
      .split("--> statement-breakpoint")
      .map((s) => s.trim())
      .filter(Boolean);
    await db.batch(statements.map((s) => db.prepare(s)));
  }
}
beforeAll(async () => {
  await server.listen();
  env = await server.getWorker<Bindings>().getEnv();
  db = env.DB;
  await server.getWorker<Bindings>().applyD1Migrations("DB");
}, 60000);
afterAll(() => server.close());

const password = "abcdef",
  signIn = "/api/auth/sign-in/email",
  me = "/api/v1/admin/users/me",
  current = "/api/v1/admin/session";
const target = (id: string) => "/api/v1/admin/users/" + id;

const request = (
  path: string,
  method = "GET",
  body?: unknown,
  cookie = "",
  ip = "2001:db8:" + crypto.randomUUID().slice(0, 4) + "::1",
  from = origin,
) =>
  server.getWorker().fetch(api + path, {
    method,
    headers: {
      ...(from ? { origin: from } : {}),
      "Content-Type": "application/json",
      cookie,
      "CF-Connecting-IP": ip,
    },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
const login = (email: string, pw = password) =>
  request(signIn, "POST", { email, password: pw });
const session = (cookie: string) => request(current, "GET", undefined, cookie);
const patch = (path: string, body: unknown, cookie: string) =>
  request(path, "PATCH", body, cookie);
const json = async (res: Awaited<ReturnType<typeof request>>) =>
  JSON.parse(await res.text());
async function error(
  res: Awaited<ReturnType<typeof request>>,
  status: number,
  code: string,
) {
  const body = await json(res);
  expect(res.status, JSON.stringify(body)).toBe(status);
  expect(res.headers.get("cache-control")).toBe("no-store");
  expect(res.headers.get("x-content-type-options")).toBe("nosniff");
  expect(res.headers.get("x-request-id")).toBe(body.error.requestId);
  expect(body.error).toEqual({
    code,
    message: expect.any(String),
    requestId: expect.any(String),
  });
}
async function cookieFor(email: string, pw = password) {
  const res = await login(email, pw);
  expect(res.status).toBe(200);
  const { data } = signInResponse.parse(await json(res));
  expect(data.user.email).toBe(email.trim().toLowerCase());
  expect(res.headers.get("cache-control")).toBe("no-store");
  expect(res.headers.get("access-control-allow-origin")).toBe(origin);
  expect(res.headers.get("access-control-allow-credentials")).toBe("true");
  const cookie = res.headers.get("set-cookie")!;
  for (const flag of [
    "HttpOnly",
    "Secure",
    "SameSite=Lax",
    "Max-Age=604800",
    "Path=/",
  ])
    expect(cookie).toContain(flag);
  expect(cookie).not.toMatch(/domain=/i);
  return cookie.split(";")[0];
}
async function info(cookie: string) {
  const res = await session(cookie);
  expect(res.status).toBe(200);
  return sessionDTO.parse((await json(res)).data);
}
async function create(label: string, role = "user", pw = password) {
  const email = label + "@example.com";
  const id = await createAccount(db, {
    name: "Alex",
    email,
    password: pw,
    role,
  });
  return { email, id };
}
const state = (id: string) =>
  db
    .prepare("SELECT * FROM staff_users WHERE id=?")
    .bind(id)
    .first<Record<string, unknown>>();
const generic = {
  code: "INVALID_EMAIL_OR_PASSWORD",
  message: "Invalid email or password",
};

export {
  api,
  origin,
  secret,
  server,
  db,
  env,
  migrate,
  password,
  signIn,
  me,
  current,
  target,
  request,
  login,
  session,
  patch,
  json,
  error,
  cookieFor,
  info,
  create,
  state,
  generic,
};
