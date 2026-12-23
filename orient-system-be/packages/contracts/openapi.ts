import { z } from "zod";
import { editMe, editUser, errors, sessionDTO, userDTO } from "./access.ts";

function schema(value: z.ZodType) {
  const result = z.toJSONSchema(value, { io: "output" });
  delete result.$schema;
  return result;
}

const json = (schema: unknown) => ({ "application/json": { schema } });
const responses = (dto: z.ZodType, codes: (keyof typeof errors)[]) => {
  const result: Record<string, unknown> = {
    "200": {
      description: "Success",
      content: json(schema(z.strictObject({ data: dto }))),
    },
  };
  for (const status of new Set(codes.map((c) => errors[c][0]))) {
    const variants = codes.filter((c) => errors[c][0] === status);
    result[status] = {
      description: variants.join(" or "),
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
};
const common = [
  "UNAUTHENTICATED",
  "SESSION_EXPIRED",
  "CSRF_INVALID",
  "SERVICE_UNAVAILABLE",
] as const;
const mutation = [
  ...common,
  "INVALID_JSON",
  "VALIDATION_ERROR",
  "FILE_TOO_LARGE",
  "UNSUPPORTED_MEDIA_TYPE",
  "FORBIDDEN",
] as const;
const requestBody = (value: z.ZodType) => ({
  required: true,
  content: json({ ...schema(value), minProperties: 1 }),
});
const origin = {
  name: "Origin",
  in: "header",
  required: true,
  schema: { type: "string", format: "uri" },
};
export const openapi = {
  openapi: "3.1.0",
  info: { title: "Orient Manager access", version: "1.0.0" },
  components: {
    securitySchemes: {
      session: {
        type: "apiKey",
        in: "cookie",
        name: "__Secure-better-auth.session_token",
      },
    },
  },
  security: [{ session: [] }],
  paths: {
    "/api/v1/admin/session": {
      get: {
        operationId: "getSession",
        responses: responses(sessionDTO, [...common]),
      },
    },
    "/api/v1/admin/users/me": {
      patch: {
        operationId: "editMyName",
        parameters: [origin],
        requestBody: requestBody(editMe),
        responses: responses(userDTO, [...mutation]),
      },
    },
    "/api/v1/admin/users/{id}": {
      patch: {
        operationId: "editUser",
        parameters: [
          origin,
          {
            name: "id",
            in: "path",
            required: true,
            schema: { type: "string", format: "uuid" },
          },
        ],
        requestBody: requestBody(editUser),
        responses: responses(userDTO, [
          ...mutation,
          "NOT_FOUND",
          "LAST_OWNER",
          "ACCOUNT_LOCKED",
        ]),
      },
    },
  },
};
