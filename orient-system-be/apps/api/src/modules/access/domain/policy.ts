import type { UserRole } from "../../../../../../packages/contracts/access.ts";

export const lifetimeSeconds = 604800;
export const maxFailures = 10;
export const administrators: readonly UserRole[] = ["owner", "admin"];

type Failure =
  | "FORBIDDEN"
  | "UNAUTHENTICATED"
  | "SESSION_EXPIRED"
  | "LAST_OWNER"
  | "ACCOUNT_LOCKED"
  | "NOT_FOUND";

export type Profile = {
  id: string;
  role: UserRole;
  isActive: boolean;
  name: string;
  email: string;
  lastLoginAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
};

export type ProfileChanges = Partial<
  Pick<Profile, "name" | "role" | "isActive">
>;

export class AccessError extends Error {
  readonly code: Failure;
  constructor(code: Failure) {
    super(code);
    this.code = code;
  }
}

export type ActorContext = {
  user: Profile;
  sessionId: string;
  expiresAt: number;
};
export interface AuthorizationPolicy {
  canManageUsers(actor: ActorContext): boolean;
}

export const policy: AuthorizationPolicy = {
  canManageUsers: ({ user }) =>
    user.isActive && administrators.includes(user.role),
};

export function requireActive(
  actor: ActorContext | null,
  now: number,
): ActorContext {
  if (!actor?.user.isActive) throw new AccessError("UNAUTHENTICATED");
  if (now >= actor.expiresAt) throw new AccessError("SESSION_EXPIRED");
  return actor;
}
