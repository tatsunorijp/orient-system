import {
  maxMenuEntities,
  maxReorderBytes,
  maxMediaBytes,
  maxImageSide,
  maxImagePixels,
  maxMultipartBytes,
  mediaTypes,
} from "../catalog/values.ts";
import { z } from "zod";
import {
  adminMenuResponse,
  publicMenuResponse,
  reorderMenuInput,
  reorderMenuResponse,
  imageKey,
  mediaUploadResponse,
  productsQuery,
  productsResponse,
  productResponse,
  createProductInput,
  updateProductInput,
  categoriesQuery,
  categoriesResponse,
  catalogId,
  categoryResponse,
  createCategoryInput,
  deleteQuery,
  updateCategoryInput,
} from "./catalog.ts";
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

// Some JSON Schema consumers (including Zod 4.6's importer) compile
// patterns without Unicode mode. These ranges are exactly Cc, LS and PS.
const catalogNameCharacter = String.raw`[^\u0000-\u001f\u007f-\u009f\u2028\u2029]`;

function schema(value: z.ZodType, io: "input" | "output" = "output") {
  const result = z.toJSONSchema(value, {
    io,
    override({ zodSchema, jsonSchema }) {
      if (io === "output") {
        if (
          zodSchema === createCategoryInput.shape.name ||
          zodSchema === createProductInput.shape.subtitle.unwrap().unwrap()
        ) {
          jsonSchema.pattern = `^${catalogNameCharacter}+$`;
        }
        return;
      }
      // JSON Schema validates the raw string. Zod applies these limits after trim.
      if (
        value === createCategoryInput ||
        value === updateCategoryInput ||
        value === categoriesQuery ||
        value === productsQuery ||
        value === createProductInput ||
        value === updateProductInput
      ) {
        if (
          zodSchema !== imageKey &&
          jsonSchema.type === "string" &&
          jsonSchema.maxLength
        ) {
          const limit = jsonSchema.maxLength;
          const chars = jsonSchema.pattern
            ? catalogNameCharacter
            : String.raw`[\s\S]`;
          const required = jsonSchema.minLength ? String.raw`(?=\S)` : "";
          jsonSchema.pattern = String.raw`^\s*${required}${chars}{0,${limit}}\s*$`;
          jsonSchema.description = `Trim before measuring the ${limit} UTF-16 code unit limit. The server requires well-formed Unicode and rejects unpaired surrogates at runtime.`;
          delete jsonSchema.maxLength;
        }
      }
      if (value === updateProductInput && jsonSchema.type === "object") {
        jsonSchema.minProperties = 1;
      }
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
  "Content-Security-Policy": {
    required: true,
    schema: {
      type: "string",
      const:
        "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
    },
  },
  "Referrer-Policy": {
    required: true,
    schema: { type: "string", const: "no-referrer" },
  },
  "Permissions-Policy": {
    required: true,
    schema: {
      type: "string",
      const: "camera=(), microphone=(), geolocation=()",
    },
  },
  "X-Content-Type-Options": {
    required: true,
    schema: { type: "string", const: "nosniff" },
  },
} as const;
const cookieName = "__Secure-better-auth.session_token";
const cookieHeader = (description: string) => ({
  "Set-Cookie": {
    required: true,
    description:
      description +
      " Host-only " +
      cookieName +
      ", Secure, HttpOnly, SameSite=Lax, Path=/.",
    schema: { type: "string" as const },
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
  schema: { type: "string" as const, format: "uri" },
};
const profile = success(z.strictObject({ data: userDTO }));
const resourceId = {
  name: "id",
  in: "path",
  required: true,
  schema: schema(catalogId, "input"),
};
const key = {
  name: "Idempotency-Key",
  in: "header",
  required: true,
  description:
    "One UUID per logical mutation. Retry the same semantic input with this key within 24 hours. Authorized retries return the original response.",
  schema: {
    type: "string" as const,
    format: "uuid",
    pattern:
      "^[0-9A-Fa-f]{8}-[0-9A-Fa-f]{4}-[1-8][0-9A-Fa-f]{3}-[89abAB][0-9A-Fa-f]{3}-[0-9A-Fa-f]{12}$",
  },
};
const listFields = schema(categoriesQuery, "input").properties!;
const versionField = schema(deleteQuery.shape.expectedVersion, "input");
const expectedVersion = {
  name: "expectedVersion",
  in: "query",
  required: true,
  description:
    "Canonical decimal from 1 through 9007199254740991. The server checks the numeric range.",
  schema: { ...versionField, pattern: "^[1-9][0-9]*$" },
};
const catalogRead = [...protectedErrors, "VALIDATION_ERROR"] as const;
const catalogWrite = [
  ...catalogRead,
  "FORBIDDEN",
  "FILE_TOO_LARGE",
  "IDEMPOTENCY_KEY_REQUIRED",
  "INVALID_IDEMPOTENCY_KEY",
  "IDEMPOTENCY_CONFLICT",
  "CATALOG_CONFLICT",
] as const;
const catalogJson = [
  ...catalogWrite,
  "INVALID_JSON",
  "UNSUPPORTED_MEDIA_TYPE",
] as const;
const categoryJson = [...catalogJson, "CATEGORY_NAME_CONFLICT"] as const;
const menuAdmission = `The complete menu supports ${maxMenuEntities} active categories (including empty ones) and enabled active products combined, regardless of stock or availability. Uncategorized products count without an extra group. A fresh addition to a full menu gives 422 MENU_CAPACITY_EXCEEDED. Invalid fields give 422 VALIDATION_ERROR. A lost admission race gives 409 CATALOG_CONFLICT. Authorized replay precedes this check.`;
const categoryBody = (input: z.ZodType, minProperties: number) => ({
  required: true,
  description:
    "JSON up to 8192 bytes. No unknown or duplicate fields. Trim text before validation. The server checks UTF-16 lengths and normalized keys. Name must be single-line, at most 100 UTF-16 code units and nonempty after normalization. Description accepts null or up to 1000 UTF-16 code units. Blank descriptions become null.",
  content: json({ ...schema(input, "input"), minProperties }),
});
const productFields = schema(productsQuery, "input").properties!;
function productBody(
  input: typeof createProductInput | typeof updateProductInput,
) {
  const body = schema(input, "input");
  const create = input === createProductInput;
  body.minProperties = create ? 1 : 2;
  return {
    required: true,
    description:
      "JSON up to 8192 bytes. Reject unknown and duplicate keys within each object. Trim text and convert blank subtitle or description to null. Name must normalize to a nonempty key. Name and subtitle are single-line. Category must be active or null. Supply a ready installation imageKey to set the server-owned pair, omit it to preserve an existing pair, or send null to clear both. No imageUrl input. Prices are nullable integer minor units. Enabled menu requires salePrice, including when unavailable. Quantity and minimum are whole for unit and pair, otherwise at most three decimal places. The server validates the merged state.",
    content: json(body),
  };
}
const mediaKey = {
  name: "key",
  in: "path",
  required: true,
  schema: schema(imageKey, "input"),
  description: "One literal, unencoded opaque key.",
};
const mediaWrite = [
  ...catalogRead,
  "FORBIDDEN",
  "FILE_TOO_LARGE",
  "IDEMPOTENCY_KEY_REQUIRED",
  "INVALID_IDEMPOTENCY_KEY",
  "IDEMPOTENCY_CONFLICT",
] as const;
const imageResponse = {
  description: "Complete image bytes. No range or conditional delivery.",
  headers: {
    ...headers,
    "Content-Length": {
      required: true,
      schema: { type: "integer", minimum: 1, maximum: maxMediaBytes },
    },
    ETag: { schema: { type: "string" } },
  },
  content: Object.fromEntries(
    mediaTypes.map((type) => [
      type,
      { schema: { type: "string", format: "binary" } },
    ]),
  ),
};
export const openapi = {
  openapi: "3.1.0",
  info: {
    title: "Orient Manager API",
    version: "1.5.0",
    description:
      "Send credentials with administrative requests. Only the exact Manager origin may use credentialed CORS and read X-Request-Id and Retry-After when present. OPTIONS preflight returns 204. Only category, product, menu order and media mutations allow Idempotency-Key alongside Content-Type. Category and product operations reject repeated and unknown query fields. VERSION_CONFLICT means the resource has changed. Refresh and try again. Non-local HTTPS responses also include Strict-Transport-Security. The session expires seven days after login without refresh. Error envelopes include the response request ID except for native login denial.",
  },
  components: {
    securitySchemes: {
      session: { type: "apiKey", in: "cookie", name: cookieName },
    },
  },
  security: [{ session: [] }],
  paths: {
    "/api/v1/admin/menu": {
      get: {
        operationId: "getAdminMenu",
        description: `Owner, admin or user. No body or query. One snapshot of all active categories including empty groups, full counts, enabled members including unavailable and out-of-stock products, and orderVersion. Order by sortOrder then ID within each sequence, uncategorized last. Above ${maxMenuEntities} categories and products combined, fail with 503.`,
        parameters: [{ ...origin, required: false }],
        responses: {
          ...failures([...catalogRead, "FILE_TOO_LARGE"]),
          200: success(adminMenuResponse),
        },
      },
    },
    "/api/v1/admin/menu/order": {
      patch: {
        operationId: "reorderMenu",
        description:
          "Owner or admin only. No query. Replace the full order at expectedOrderVersion. Logical no-ops preserve sparse or tied positions and revision. A replay returns the original receipt. Refresh the full menu after success.",
        parameters: [origin, key],
        requestBody: {
          required: true,
          description: `JSON up to ${maxReorderBytes} UTF-8 bytes. No duplicate keys. Each active category exactly once including empty groups. Each enabled active product exactly once in its current group. IDs are case-insensitive. Include a final null group only for nonempty uncategorized membership. Array order matters. At most ${maxMenuEntities} real categories plus products combined, otherwise 503. Invalid structure gives 422. Stale revision and membership mismatch give 409.`,
          content: json(schema(reorderMenuInput, "input")),
        },
        responses: {
          ...failures([...catalogJson, "VERSION_CONFLICT"]),
          200: success(reorderMenuResponse),
        },
      },
    },
    "/api/v1/public/menu": {
      get: {
        operationId: "getPublicMenu",
        security: [],
        description: `Credentialless GET with wildcard CORS. No body or query. Visible products only, with a sale price in installation currency minor units, enabled and available menu and no enabled zero-stock inventory. Only referenced active categories. Same order as admin. Above ${maxMenuEntities} returned categories plus products, fail with 503.`,
        responses: {
          ...failures([
            "VALIDATION_ERROR",
            "FILE_TOO_LARGE",
            "SERVICE_UNAVAILABLE",
          ]),
          200: {
            ...success(publicMenuResponse),
            headers: {
              ...headers,
              "Access-Control-Allow-Origin": {
                required: true,
                schema: { type: "string", const: "*" },
              },
            },
          },
        },
      },
    },
    "/api/v1/admin/media": {
      post: {
        operationId: "uploadMedia",
        description:
          "Owner or admin only. No query fields. The URL is stable and public only while referenced by a visible product. Replay uses the exact bytes, type and size regardless of filename or framing.",
        parameters: [origin, key],
        requestBody: {
          required: true,
          description: `One nonempty file part with a filename and matching MIME. Static JPEG, PNG or WebP only. Inclusive limits of ${maxMediaBytes} file bytes, ${maxImageSide} pixels per side and ${maxImagePixels} total pixels. At most ${maxMultipartBytes} multipart bytes and 8192 part header bytes. Stores exact bytes without conversion, compression or resizing. Structural checks cannot guarantee decoding or detect every malicious payload. File or envelope overflow returns 413, unsupported request type 415 and invalid framing, dimensions, animation or content 422.`,
          content: {
            "multipart/form-data": {
              schema: {
                type: "object",
                additionalProperties: false,
                required: ["file"],
                properties: {
                  file: {
                    type: "string",
                    format: "binary",
                    minLength: 1,
                    maxLength: maxMediaBytes,
                  },
                },
              },
              encoding: { file: { contentType: mediaTypes.join(", ") } },
            },
          },
        },
        responses: {
          ...failures([...mediaWrite, "UNSUPPORTED_MEDIA_TYPE"]),
          201: success(mediaUploadResponse),
        },
      },
    },
    "/api/v1/admin/media/{key}": {
      get: {
        operationId: "getAdminMedia",
        description:
          "Owner, admin or user. Private preview of ready media. No body or query.",
        parameters: [{ ...origin, required: false }, mediaKey],
        responses: {
          ...failures([...catalogRead, "NOT_FOUND"]),
          200: imageResponse,
        },
      },
      delete: {
        operationId: "deleteMedia",
        description:
          "Owner or admin only. No body or query. All references, including historical products, prevent deletion.",
        parameters: [origin, mediaKey, key],
        responses: {
          ...failures([...mediaWrite, "NOT_FOUND", "MEDIA_IN_USE"]),
          204: {
            description:
              "Empty response after durable logical retirement. Reads and associations stop immediately. Neither DELETE nor authorized replay accesses R2. Scheduled maintenance handles physical cleanup.",
            headers,
          },
        },
      },
    },
    "/api/v1/public/media/{key}": {
      get: {
        operationId: "getPublicMedia",
        security: [],
        description:
          "Public only while a non-deleted referencing product has an enabled and available menu, a sale price and no enabled zero-stock inventory. No body or query.",
        parameters: [mediaKey],
        responses: {
          ...failures(["NOT_FOUND", "VALIDATION_ERROR", "SERVICE_UNAVAILABLE"]),
          200: imageResponse,
        },
      },
    },
    "/api/v1/admin/categories": {
      get: {
        operationId: "listCategories",
        description:
          "Owner, admin or user. Active categories ordered by normalized name then ID. Counts include all active assigned products. Total includes matches outside this page.",
        parameters: [
          { ...origin, required: false },
          {
            name: "q",
            in: "query",
            schema: listFields.q,
            description:
              "Literal name substring only. Trim, remove combining marks and lowercase. The server requires a nonempty normalized key and at most 1000 trimmed UTF-16 code units. Descriptions are excluded.",
          },
          {
            name: "offset",
            in: "query",
            schema: listFields.offset,
            description:
              "Canonical decimal from 0 through 9007199254740991, default 0. The server checks the numeric range.",
          },
          {
            name: "limit",
            in: "query",
            schema: listFields.limit,
            description: "Page size, default 25.",
          },
        ],
        responses: {
          ...failures(catalogRead),
          200: success(categoriesResponse),
        },
      },
      post: {
        operationId: "createCategory",
        description: `Owner or admin only. Append a category with a unique active normalized name. Description defaults to null. No query fields. Each new category needs one menu slot. ${menuAdmission}`,
        parameters: [origin, key],
        requestBody: categoryBody(createCategoryInput, 1),
        responses: {
          ...failures([...categoryJson, "MENU_CAPACITY_EXCEEDED"]),
          201: success(categoryResponse),
        },
      },
    },
    "/api/v1/admin/categories/{id}": {
      get: {
        operationId: "getCategory",
        description:
          "Owner, admin or user. One active category with its active product count. No query fields.",
        parameters: [{ ...origin, required: false }, resourceId],
        responses: {
          ...failures([...catalogRead, "NOT_FOUND"]),
          200: success(categoryResponse),
        },
      },
      patch: {
        operationId: "updateCategory",
        description:
          "Owner or admin only. Supply expectedVersion and at least one of name or description. Omission preserves fields. Unchanged values preserve the version. No query fields.",
        parameters: [origin, resourceId, key],
        requestBody: categoryBody(updateCategoryInput, 2),
        responses: {
          ...failures([...categoryJson, "NOT_FOUND", "VERSION_CONFLICT"]),
          200: success(categoryResponse),
        },
      },
      delete: {
        operationId: "deleteCategory",
        description:
          "Owner or admin only. No body. Soft-delete and unlink all active products. Append enabled menu members to the uncategorized group in prior order.",
        parameters: [origin, resourceId, key, expectedVersion],
        responses: {
          ...failures([...catalogWrite, "NOT_FOUND", "VERSION_CONFLICT"]),
          204: { description: "Deleted. Empty response.", headers },
        },
      },
    },
    "/api/v1/admin/products": {
      get: {
        operationId: "listProducts",
        description:
          "Owner, admin or user. Active products including purchase price, ordered by normalized name then ID. Combine filters with AND. Total counts all matches before pagination. Stock is not_tracked for missing or disabled inventory, out_of_stock at zero, low_stock at or below a non-null minimum, otherwise in_stock.",
        parameters: [
          { ...origin, required: false },
          {
            name: "q",
            in: "query",
            schema: productFields.q,
            description:
              "Literal name substring only. Trim, remove combining marks and lowercase. Requires a nonempty normalized key and at most 100 trimmed UTF-16 code units.",
          },
          {
            name: "categoryId",
            in: "query",
            schema: productFields.categoryId,
            description:
              "Exact category UUID or uncategorized for null assignments.",
          },
          {
            name: "status",
            in: "query",
            schema: productFields.status,
            description:
              "menu includes enabled members regardless of availability or stock. not_menu includes absent or disabled membership. Stock filters require enabled tracking. Zero takes precedence over low stock.",
          },
          {
            name: "offset",
            in: "query",
            schema: productFields.offset,
            description:
              "Canonical decimal from 0 through 9007199254740991, default 0.",
          },
          {
            name: "limit",
            in: "query",
            schema: productFields.limit,
            description: "Page size, default 25.",
          },
        ],
        responses: { ...failures(catalogRead), 200: success(productsResponse) },
      },
      post: {
        operationId: "createProduct",
        description: `Owner or admin only. No query fields. Repeated names allowed. Omitted nullable fields and configurations default to null. First menu availability defaults to true and minimum stock to null. Only creation with menu.isEnabled true needs a menu slot. ${menuAdmission}`,
        parameters: [origin, key],
        requestBody: productBody(createProductInput),
        responses: {
          ...failures([...catalogJson, "MENU_CAPACITY_EXCEEDED"]),
          201: success(productResponse),
        },
      },
    },
    "/api/v1/admin/products/{id}": {
      get: {
        operationId: "getProduct",
        description:
          "Owner, admin or user. Full active product including purchase price and derived stock status. No query fields.",
        parameters: [{ ...origin, required: false }, resourceId],
        responses: {
          ...failures([...catalogRead, "NOT_FOUND"]),
          200: success(productResponse),
        },
      },
      patch: {
        operationId: "updateProduct",
        description: `Owner or admin only. No query fields. Require expectedVersion and at least one change. Nested changes must be nonempty. Omission preserves values. Disable to retain configuration, null cannot remove it. First configuration requires isEnabled and, for inventory, unit and stockQuantity. Availability defaults to true and minimum to null. Changing unit requires explicit stockQuantity and minimumStock, plus purchasePrice if previously set. Unchanged values preserve version and time. Only enabling absent or disabled menu membership needs a menu slot. Edits, moves of enabled members and disabling remain possible even above capacity. ${menuAdmission}`,
        parameters: [origin, resourceId, key],
        requestBody: productBody(updateProductInput),
        responses: {
          ...failures([
            ...catalogJson,
            "MENU_CAPACITY_EXCEEDED",
            "NOT_FOUND",
            "VERSION_CONFLICT",
          ]),
          200: success(productResponse),
        },
      },
      delete: {
        operationId: "deleteProduct",
        description:
          "Owner or admin only. No body. Soft-delete the active product, retaining configurations, category and image history.",
        parameters: [origin, resourceId, key, expectedVersion],
        responses: {
          ...failures([...catalogWrite, "NOT_FOUND", "VERSION_CONFLICT"]),
          204: { description: "Deleted. Empty response.", headers },
        },
      },
    },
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
