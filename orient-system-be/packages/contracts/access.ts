import { z } from "zod";
import { userRoles } from "../access/roles.ts";

export const role = z.enum(userRoles);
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
export const sessionResponse = z.strictObject({ data: sessionDTO });
export const signInResponse = sessionResponse.extend({
  redirect: z.literal(false),
});
export type UserDTO = z.infer<typeof userDTO>;
export type EditUser = z.infer<typeof editUser>;
export type EditMe = z.infer<typeof editMe>;
export type SignInRequest = z.infer<typeof credentials>;
export type SessionDTO = z.infer<typeof sessionDTO>;
export type SessionResponse = z.infer<typeof sessionResponse>;
export type SignInResponse = z.infer<typeof signInResponse>;
export type { UserRole } from "../access/roles.ts";

export { errors, type ErrorCode } from "./errors.ts";

export const signedOut = { success: true } as const;
export const invalidLogin = {
  code: "INVALID_EMAIL_OR_PASSWORD",
  message: "Invalid email or password",
} as const;
