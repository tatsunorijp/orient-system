// Shared by domain policy, transport validation and persistence metadata.
export const userRoles = ["owner", "admin", "user"] as const;
export type UserRole = (typeof userRoles)[number];
