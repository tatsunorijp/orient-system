import type {
  ErrorCode,
  UserDTO,
  UserRole,
} from "../../../../../../packages/contracts/access.ts";

export const lifetimeSeconds = 604800;
export const maxFailures = 10;
export const administrators: readonly UserRole[] = ["owner", "admin"];

export class AccessError extends Error {
  readonly code: ErrorCode;
  constructor(code: ErrorCode) {
    super(code);
    this.code = code;
  }
}

export type ActorContext = {
  user: UserDTO;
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
