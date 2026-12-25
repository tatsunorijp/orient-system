import { z } from "zod";
import {
  credentials,
  editMe,
  editUser,
  email,
  name,
  errors,
  invalidLogin,
  sessionResponse,
  signInResponse,
  signedOut,
  userDTO,
  userId,
  type ErrorCode,
} from "./access.ts";

function schema(value: z.ZodType, io: "input" | "output" = "output") {
  const result = z.toJSONSchema(value, {
    io,
    override({ zodSchema, jsonSchema }) {
      if (io !== "input") return;
      // JSON Schema validates the raw string. Zod applies these limits after trim.
      if (zodSchema === email) {
        const limit = email.out.maxLength;
        const address = z.regexes.email.source.slice(1, -1);
        jsonSchema.pattern = String.raw`^\s*(?=\S{1,${limit}}\s*$)${address}\s*$`;
        jsonSchema.description = `Trimmed and lowercased before email validation (maximum ${limit} characters).`;
      }
      if (zodSchema === name) {
        // Permit surrounding whitespace, excluding control characters in the trimmed name.
        jsonSchema.pattern = String.raw`^\s*(?=\S)[^\u0000-\u001f\u007f-\u009f]{1,${name.maxLength}}\s*$`;
        jsonSchema.description = `After trimming, 1–${name.maxLength} UTF-16 code units without control characters.`;
        delete jsonSchema.maxLength;
      }
    },
  });
  delete result.$schema;
  return result;
}

const json = (schema: z.core.JSONSchema.JSONSchema) => ({
  "application/json": { schema },
});
const headers = {
  "X-Request-Id": {
    required: true,
    schema: { type: "string", format: "uuid" },
  },
  "Cache-Control": {
    required: true,
    schema: { type: "string", const: "no-store" },
  },
  "X-Content-Type-Options": {
    required: true,
    schema: { type: "string", const: "nosniff" },
  },
};
const cookieName = "__Secure-better-auth.session_token";
const cookieHeader = (description: string) => ({
  "Set-Cookie": {
    required: true,
    description:
      description +
      " Host-only " +
      cookieName +
      ", Secure, HttpOnly, SameSite=Lax, Path=/.",
    schema: { type: "string" },
  },
});
const success = (body: z.ZodType, cookie?: string) => ({
  description: "Success",
  headers: { ...headers, ...(cookie ? cookieHeader(cookie) : {}) },
  content: json(schema(body)),
});
function failures(codes: readonly ErrorCode[]) {
  const result: Record<
    number,
    {
      description: string;
      headers: typeof headers;
      content: ReturnType<typeof json>;
    }
  > = {};
  for (const status of new Set(codes.map((c) => errors[c][0]))) {
    const variants = codes.filter((c) => errors[c][0] === status);
    result[status] = {
      description: variants.join(" or "),
      headers: {
        ...headers,
        ...(status === 429
          ? {
              "Retry-After": {
                required: true,
                description: "Seconds until the next UTC minute.",
                schema: { type: "integer", minimum: 1, maximum: 60 },
              },
            }
          : {}),
      },
      content: json(
        schema(
          z.strictObject({
            error: z.strictObject({
              code: z.enum(variants),
              message: z.string(),
              requestId: z.uuid(),
            }),
          }),
        ),
      ),
    };
  }
  return result;
}
const common = ["CSRF_INVALID", "SERVICE_UNAVAILABLE"] as const;
const protectedErrors = [
  ...common,
  "UNAUTHENTICATED",
  "SESSION_EXPIRED",
] as const;
const inputErrors = [
  "INVALID_JSON",
  "VALIDATION_ERROR",
  "FILE_TOO_LARGE",
  "UNSUPPORTED_MEDIA_TYPE",
] as const;
const mutation = [...protectedErrors, ...inputErrors, "FORBIDDEN"] as const;
const requestBody = (value: z.ZodType) => ({
  required: true,
  description:
    "JSON only, at most 8192 bytes. Trim names and normalize email by trimming and lowercasing. Passwords are passed unchanged.",
  content: json({ ...schema(value, "input"), minProperties: 1 }),
});
const origin = {
  name: "Origin",
  in: "header",
  required: true,
  description: "Exact configured HTTPS Manager origin.",
  schema: { type: "string", format: "uri" },
};
const profile = success(z.strictObject({ data: userDTO }));
export const openapi = {
  openapi: "3.1.0",
  info: {
    title: "Orient Manager access",
    version: "1.1.0",
    description:
      "Send credentials with requests. Only the exact Manager origin may use credentialed CORS and read X-Request-Id and Retry-After when present. OPTIONS preflight returns 204 and allows GET, POST, PATCH and Content-Type. The session expires seven days after login without refresh. Error envelopes include the response request ID except for native login denial.",
  },
  components: {
    securitySchemes: {
      session: { type: "apiKey", in: "cookie", name: cookieName },
    },
  },
  security: [{ session: [] }],
  paths: {
    "/api/auth/sign-in/email": {
      post: {
        operationId: "signInEmail",
        security: [],
        parameters: [origin],
        description:
          "Sets the session cookie and returns the same data as getSession. No follow-up lookup is needed. 20 attempts per source IP per UTC minute, including malformed JSON. Ten consecutive incorrect passwords lock the account until operator recovery. Login accepts 1–128 UTF-16 code units.",
        requestBody: requestBody(credentials),
        responses: {
          ...failures([...common, ...inputErrors, "RATE_LIMITED"]),
          200: success(
            signInResponse,
            "Creates an independent session with Max-Age=604800.",
          ),
          401: {
            description:
              "Generic denial for invalid credentials or an unavailable account.",
            headers,
            content: json(
              schema(
                z.strictObject({
                  code: z.literal(invalidLogin.code),
                  message: z.literal(invalidLogin.message),
                }),
              ),
            ),
          },
        },
      },
    },
    "/api/auth/sign-out": {
      post: {
        operationId: "signOut",
        parameters: [origin],
        description:
          "Revokes only the current session. No body required. A supplied body is ignored up to 8192 bytes.",
        responses: {
          ...failures([...protectedErrors, "FILE_TOO_LARGE"]),
          200: success(
            z.strictObject({ success: z.literal(signedOut.success) }),
            "Clears the current cookie with Max-Age=0.",
          ),
        },
      },
    },
    "/api/v1/admin/session": {
      get: {
        operationId: "getSession",
        parameters: [{ ...origin, required: false }],
        responses: {
          ...failures(protectedErrors),
          200: success(sessionResponse),
        },
      },
    },
    "/api/v1/admin/users/me": {
      patch: {
        operationId: "editMyName",
        parameters: [origin],
        requestBody: requestBody(editMe),
        responses: { ...failures([...mutation, "NOT_FOUND"]), 200: profile },
      },
    },
    "/api/v1/admin/users/{id}": {
      patch: {
        operationId: "editUser",
        description: "Owner or admin only, including edits to peers.",
        parameters: [
          origin,
          {
            name: "id",
            in: "path",
            required: true,
            schema: schema(userId, "input"),
          },
        ],
        requestBody: requestBody(editUser),
        responses: {
          ...failures([
            ...mutation,
            "NOT_FOUND",
            "LAST_OWNER",
            "ACCOUNT_LOCKED",
          ]),
          200: profile,
        },
      },
    },
  },
};
