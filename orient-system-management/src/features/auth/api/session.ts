import { ApiError, isRecord, type ApiClient } from "../../../shared/api/client";

const uuid =
  /^(?:[\da-f]{8}-[\da-f]{4}-[1-8][\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}|00000000-0000-0000-0000-000000000000|ffffffff-ffff-ffff-ffff-ffffffffffff)$/i;
const email =
  /^(?:[A-Za-z0-9_'+-]+\.)*[A-Za-z0-9_'+-]*[A-Za-z0-9_+-]@(?:[A-Za-z0-9][A-Za-z0-9-]*\.)+[A-Za-z]{2,}$/;

function isUtc(value: unknown): value is string {
  if (
    typeof value !== "string" ||
    !/^\d{4}-\d\d-\d\dT[0-2]\d:[0-5]\d:[0-5]\d(?:\.\d+)?Z$/.test(value)
  )
    return false;
  const date = new Date(value);
  // Date.parse alone silently rolls impossible dates into the following month.
  return (
    Number.isFinite(date.getTime()) &&
    date.toISOString().slice(0, 19) === value.slice(0, 19)
  );
}

interface Session {
  user: {
    id: string;
    name: string;
    email: string;
    role: "owner" | "admin" | "user";
    isActive: true;
    lastLoginAt: string | null;
    createdAt: string;
    updatedAt: string;
  };
  expiresAt: string;
}

function hasFields(
  value: unknown,
  fields: string[],
): value is Record<string, unknown> {
  return (
    isRecord(value) &&
    Object.keys(value).length === fields.length &&
    fields.every((field) => Object.hasOwn(value, field))
  );
}

export function decodeSession(body: unknown): Session | undefined {
  if (hasFields(body, ["data"])) return decodeSessionData(body.data);
}

export function decodeSignIn(body: unknown): Session | undefined {
  if (hasFields(body, ["data", "redirect"]) && body.redirect === false)
    return decodeSessionData(body.data);
}

function decodeSessionData(data: unknown): Session | undefined {
  if (!hasFields(data, ["user", "expiresAt"])) return;
  const { user, expiresAt } = data;
  if (
    !hasFields(user, [
      "id",
      "name",
      "email",
      "role",
      "isActive",
      "lastLoginAt",
      "createdAt",
      "updatedAt",
    ]) ||
    !isUtc(expiresAt) ||
    Date.parse(expiresAt) <= Date.now()
  )
    return;
  const { id, name, role, isActive, lastLoginAt, createdAt, updatedAt } = user;
  if (
    typeof id !== "string" ||
    !uuid.test(id) ||
    typeof name !== "string" ||
    !name.trim() ||
    name.length > 120 ||
    /\p{Cc}/u.test(name) ||
    typeof user.email !== "string" ||
    user.email.length > 254 ||
    !email.test(user.email) ||
    (role !== "owner" && role !== "admin" && role !== "user") ||
    isActive !== true ||
    !(lastLoginAt === null || isUtc(lastLoginAt)) ||
    !isUtc(createdAt) ||
    !isUtc(updatedAt)
  )
    return;
  return {
    user: {
      id,
      name,
      email: user.email,
      role,
      isActive,
      lastLoginAt,
      createdAt,
      updatedAt,
    },
    expiresAt,
  };
}

export type Lookup =
  | { status: "verified"; session: Session; fromSignIn?: true }
  | { status: "denied"; expired: boolean }
  | { status: "unverified" };

export type SignInInput = { email: string; password: string };

export function requestSignIn(
  request: ApiClient,
  credentials: SignInInput,
  signal: AbortSignal,
) {
  return request(
    "/api/auth/sign-in/email",
    {
      method: "POST",
      json: { email: credentials.email, password: credentials.password },
      signal,
    },
    decodeSignIn,
  );
}

export async function lookupSession(
  request: ApiClient,
  signal: AbortSignal,
): Promise<Lookup> {
  try {
    const session = await request(
      "/api/v1/admin/session",
      { method: "GET", signal },
      decodeSession,
    );
    return { status: "verified", session };
  } catch (error) {
    if (error instanceof ApiError) {
      if (error.status === 401) {
        if (
          error.format === "application" &&
          (error.code === "UNAUTHENTICATED" || error.code === "SESSION_EXPIRED")
        ) {
          return {
            status: "denied",
            expired: error.code === "SESSION_EXPIRED",
          };
        }
        return { status: "unverified" };
      }
      if (error.kind === "response") return { status: "unverified" };
    }
    throw error;
  }
}
