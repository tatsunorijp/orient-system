import { z } from "zod";

export const role = z.enum(["owner", "admin", "user"]);
export const email = z.string().trim().toLowerCase().pipe(z.email().max(254));
export const name = z
  .string()
  .trim()
  .min(1)
  .max(120)
  .regex(/^[^\p{Cc}]+$/u);
export const maxPasswordLength = 128;
export const minPasswordLength = 6;
export const password = z
  .string()
  .max(maxPasswordLength)
  .refine((p) => Array.from(p).length >= minPasswordLength);
export const credentials = z.strictObject({
  email,
  password: z.string().min(1).max(maxPasswordLength),
});
export const createInput = z.strictObject({ name, email, role, password });
export const resetInput = z.strictObject({ email, password });
export const editMe = z.strictObject({ name });
export const editUser = z
  .strictObject({ name, role, isActive: z.boolean() })
  .partial()
  .refine((v) => Object.keys(v).length > 0);
export const userId = z.uuid();
export const userDTO = z.strictObject({
  id: userId,
  name,
  email,
  role,
  isActive: z.boolean(),
  lastLoginAt: z.iso.datetime().nullable(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});
export const sessionDTO = z.strictObject({
  user: userDTO,
  expiresAt: z.iso.datetime(),
});
export type UserDTO = z.infer<typeof userDTO>;
export type EditUser = z.infer<typeof editUser>;
export type UserRole = z.infer<typeof role>;

export const errors = {
  INVALID_JSON: [400, "Malformed JSON."],
  UNAUTHENTICATED: [401, "Sign in to continue."],
  SESSION_EXPIRED: [401, "Your session has expired. Sign in again."],
  FORBIDDEN: [403, "You do not have permission to perform this action."],
  CSRF_INVALID: [403, "Invalid request origin."],
  NOT_FOUND: [404, "Resource not found."],
  ACCOUNT_LOCKED: [409, "Password recovery is required."],
  LAST_OWNER: [409, "Keep at least one active owner."],
  FILE_TOO_LARGE: [413, "Request body too large."],
  UNSUPPORTED_MEDIA_TYPE: [415, "Send JSON."],
  VALIDATION_ERROR: [422, "Invalid request fields."],
  RATE_LIMITED: [429, "Too many attempts. Try again later."],
  SERVICE_UNAVAILABLE: [503, "Service unavailable."],
} as const;
export type ErrorCode = keyof typeof errors;
