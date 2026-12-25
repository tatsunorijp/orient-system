import { userRoles } from "../access/roles.ts";
import { sql } from "drizzle-orm";
import {
  check,
  index,
  integer,
  sqliteTable,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";

const id = () => text("id").primaryKey();
const date = (name: string) => integer(name, { mode: "timestamp_ms" });
const timestamps = () => ({
  createdAt: date("created_at").notNull(),
  updatedAt: date("updated_at")
    .notNull()
    .$onUpdate(() => new Date()),
});

export const user = sqliteTable(
  "auth_users",
  {
    id: id(),
    name: text("name").notNull(),
    email: text("email").unique().notNull(),
    emailVerified: integer("email_verified", { mode: "boolean" })
      .notNull()
      .default(false),
    image: text("image"),
    ...timestamps(),
  },
  (t) => [check("normalized_email", sql`${t.email}=lower(trim(${t.email}))`)],
);

const subject = (name: string) =>
  text(name)
    .notNull()
    .references(() => user.id, { onDelete: "cascade" });
export const account = sqliteTable(
  "auth_accounts",
  {
    id: id(),
    userId: subject("user_id"),
    accountId: text("account_id").notNull(),
    providerId: text("provider_id").notNull(),
    accessToken: text("access_token"),
    refreshToken: text("refresh_token"),
    idToken: text("id_token"),
    accessTokenExpiresAt: date("access_token_expires_at"),
    refreshTokenExpiresAt: date("refresh_token_expires_at"),
    scope: text("scope"),
    password: text("password").notNull(),
    ...timestamps(),
  },
  (t) => [
    uniqueIndex("credential_user").on(t.userId),
    check(
      "credential_only",
      sql`${t.providerId}='credential' AND ${t.accountId}=${t.userId}`,
    ),
  ],
);

export const session = sqliteTable(
  "auth_sessions",
  {
    id: id(),
    userId: subject("user_id"),
    token: text("token").notNull().unique(),
    expiresAt: date("expires_at").notNull(),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    accessVersion: integer("access_version").notNull(),
    ...timestamps(),
  },
  (t) => [
    index("sessions_by_user").on(t.userId),
    index("sessions_expiry").on(t.expiresAt),
    check("absolute_lifetime", sql`${t.expiresAt}=${t.createdAt}+604800000`),
  ],
);

export const verification = sqliteTable(
  "auth_verifications",
  {
    id: id(),
    identifier: text("identifier").notNull(),
    value: text("value").notNull(),
    expiresAt: date("expires_at").notNull(),
    ...timestamps(),
  },
  (t) => [index("verification_identifier").on(t.identifier)],
);

export const staff = sqliteTable(
  "staff_users",
  {
    id: id(),
    authSubject: subject("auth_subject").unique(),
    name: text("name").notNull(),
    role: text("role", { enum: userRoles }).notNull(),
    isActive: integer("is_active", { mode: "boolean" }).notNull().default(true),
    failedLoginAttempts: integer("failed_login_attempts").notNull().default(0),
    lockedAt: date("locked_at"),
    lastLoginAt: date("last_login_at"),
    accessVersion: integer("access_version").notNull().default(0),
    ...timestamps(),
  },
  (t) => [
    check("staff_role", sql`${t.role} IN ('owner','admin','user')`),
    check(
      "lock_state",
      sql`(${t.failedLoginAttempts} BETWEEN 0 AND 9 AND ${t.lockedAt} IS NULL) OR
    (${t.failedLoginAttempts}=10 AND ${t.lockedAt} IS NOT NULL AND ${t.isActive}=0)`,
    ),
  ],
);

export const audit = sqliteTable("audit_logs", {
  id: id(),
  actorUserId: text("actor_user_id"),
  action: text("action").notNull(),
  resourceId: text("resource_id").notNull(),
  requestId: text("request_id").notNull(),
  createdAt: date("created_at").notNull(),
});
export const limits = sqliteTable("login_limits", {
  source: text("source").primaryKey(),
  window: integer("window").notNull(),
  attempts: integer("attempts").notNull(),
});
