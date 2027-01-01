import {
  maxOperationLength,
  maxResponseBytes,
  maxRetentionMs,
} from "../idempotency/policy.ts";
import { userRoles } from "../access/roles.ts";
import {
  inventoryUnits,
  maxMediaBytes,
  maxScaledStock,
  maxTimestampMs,
  mediaTypes,
  stockScale,
  textLimits,
} from "../catalog/values.ts";
import { sql, type SQL } from "drizzle-orm";
import {
  check,
  index,
  integer,
  primaryKey,
  sqliteTable,
  text,
  uniqueIndex,
  type SQLiteColumn,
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

// Catalog. SQLite affinity alone still permits fractional and nonnumeric values.
// DDL has no bound parameters. Only inline static schema constants.
const constraint = (name: string, expression: SQL) =>
  check(name, expression.inlineParams());

function integerRange(
  column: SQLiteColumn,
  min = 0,
  max = Number.MAX_SAFE_INTEGER,
) {
  const valid = sql`typeof(${column})='integer' AND ${column} BETWEEN ${min} AND ${max}`;
  return constraint(
    `${column.name}_range`,
    column.notNull ? valid : sql`${column} IS NULL OR (${valid})`,
  );
}

const timestampRange = (column: SQLiteColumn) =>
  integerRange(column, 0, maxTimestampMs);

const catalogFields = () => ({
  id: id(),
  name: text("name").notNull(),
  normalizedName: text("normalized_name").notNull(),
  description: text("description"),
  sortOrder: integer("sort_order").notNull(),
  version: integer("version").notNull().default(1),
  createdAt: date("created_at").notNull(),
  lastUpdatedAt: date("last_updated_at").notNull(),
  deletedAt: date("deleted_at"),
});

function catalogChecks(
  t: Record<keyof ReturnType<typeof catalogFields>, SQLiteColumn>,
) {
  return [
    constraint(
      "display_name",
      sql`typeof(${t.name})='text' AND ${t.name}=trim(${t.name}) AND length(${t.name}) BETWEEN 1 AND ${textLimits.name}`,
    ),
    constraint("search_key", sql`typeof(${t.normalizedName})='text'`),
    constraint(
      "description_length",
      sql`length(${t.description}) BETWEEN 1 AND ${textLimits.description}`,
    ),
    integerRange(t.sortOrder),
    integerRange(t.version, 1),
    timestampRange(t.createdAt),
    timestampRange(t.lastUpdatedAt),
    timestampRange(t.deletedAt),
    constraint(
      "chronology",
      sql`${t.createdAt} <= ${t.lastUpdatedAt} AND
      (${t.version} > 1 OR ${t.createdAt} = ${t.lastUpdatedAt}) AND
      (${t.deletedAt} IS NULL OR ${t.deletedAt} BETWEEN ${t.createdAt} AND ${t.lastUpdatedAt})`,
    ),
  ];
}

export const categories = sqliteTable("categories", catalogFields(), (t) => [
  ...catalogChecks(t),
  uniqueIndex("active_category_name")
    .on(t.normalizedName)
    .where(sql`${t.deletedAt} IS NULL`),
  index("active_category_order")
    .on(t.sortOrder, t.id)
    .where(sql`${t.deletedAt} IS NULL`),
]);

export const mediaAssets = sqliteTable(
  "media_assets",
  {
    key: text("key").primaryKey(),
    contentType: text("content_type", { enum: mediaTypes }).notNull(),
    sizeBytes: integer("size_bytes").notNull(),
    createdByUserId: text("created_by_user_id")
      .notNull()
      .references(() => staff.id, { onDelete: "restrict" }),
    createdAt: date("created_at").notNull(),
  },
  (t) => [
    constraint(
      "asset_key",
      sql`length(${t.key}) > 0 AND ${t.key} NOT IN ('.','..') AND ${t.key} NOT GLOB '*[^a-zA-Z0-9._~-]*'`,
    ),
    constraint("asset_type", sql`${t.contentType} IN ${mediaTypes}`),
    integerRange(t.sizeBytes, 1, maxMediaBytes),
    timestampRange(t.createdAt),
    index("assets_by_creator").on(t.createdByUserId),
  ],
);

export const products = sqliteTable(
  "products",
  {
    ...catalogFields(),
    categoryId: text("category_id").references(() => categories.id, {
      onDelete: "restrict",
    }),
    subtitle: text("subtitle"),
    imageKey: text("image_key").references(() => mediaAssets.key, {
      onDelete: "restrict",
    }),
    imageUrl: text("image_url"),
    purchasePrice: integer("purchase_price"),
    salePrice: integer("sale_price"),
  },
  (t) => [
    ...catalogChecks(t),
    constraint(
      "subtitle_length",
      sql`length(${t.subtitle}) BETWEEN 1 AND ${textLimits.subtitle}`,
    ),
    constraint(
      "paired_image",
      sql`(${t.imageKey} IS NULL) = (${t.imageUrl} IS NULL)`,
    ),
    integerRange(t.purchasePrice),
    integerRange(t.salePrice),
    index("products_by_category").on(
      t.categoryId,
      t.deletedAt,
      t.sortOrder,
      t.id,
    ),
    index("active_product_name")
      .on(t.normalizedName, t.id)
      .where(sql`${t.deletedAt} IS NULL`),
    index("products_by_image")
      .on(t.imageKey)
      .where(sql`${t.imageKey} IS NOT NULL`),
  ],
);

const productReference = () =>
  text("product_id")
    .primaryKey()
    .references(() => products.id, { onDelete: "restrict" });
const enabled = () => integer("is_enabled", { mode: "boolean" }).notNull();

export const productMenu = sqliteTable(
  "product_menu",
  {
    productId: productReference(),
    isEnabled: enabled(),
    isAvailable: integer("is_available", { mode: "boolean" })
      .notNull()
      .default(true),
  },
  (t) => [integerRange(t.isEnabled, 0, 1), integerRange(t.isAvailable, 0, 1)],
);

export const productInventory = sqliteTable(
  "product_inventory",
  {
    productId: productReference(),
    isEnabled: enabled(),
    unit: text("unit", { enum: inventoryUnits }).notNull(),
    stockQuantityScaled: integer("stock_quantity_scaled").notNull(),
    minimumStockScaled: integer("minimum_stock_scaled"),
  },
  (t) => [
    integerRange(t.isEnabled, 0, 1),
    constraint("inventory_unit", sql`${t.unit} IN ${inventoryUnits}`),
    integerRange(t.stockQuantityScaled, 0, maxScaledStock),
    integerRange(t.minimumStockScaled, 0, maxScaledStock),
    constraint(
      "whole_quantities",
      sql`${t.unit} NOT IN ('unit','pair') OR
    (${t.stockQuantityScaled} % ${stockScale} = 0 AND (${t.minimumStockScaled} IS NULL OR ${t.minimumStockScaled} % ${stockScale} = 0))`,
    ),
  ],
);

export const menuOrder = sqliteTable(
  "menu_order",
  {
    id: integer("id").primaryKey(),
    orderVersion: integer("order_version").notNull().default(1),
    lastUpdatedAt: date("last_updated_at").notNull(),
  },
  (t) => [
    constraint("singleton", sql`${t.id} = 1`),
    integerRange(t.orderVersion, 1),
    timestampRange(t.lastUpdatedAt),
  ],
);

export const idempotencyRecords = sqliteTable(
  "idempotency_records",
  {
    actorId: text("actor_id")
      .notNull()
      .references(() => staff.id, { onDelete: "restrict" }),
    operation: text("operation").notNull(),
    key: text("key").notNull(),
    requestHash: text("request_hash").notNull(),
    responseStatus: integer("response_status").notNull(),
    responseBody: text("response_body"),
    createdAt: date("created_at").notNull(),
    expiresAt: date("expires_at").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.actorId, t.operation, t.key] }),
    index("idempotency_expiry").on(t.expiresAt),
    constraint(
      "operation_name",
      sql`typeof(${t.operation})='text'
      AND length(${t.operation}) BETWEEN 1 AND ${maxOperationLength}
      AND length(CAST(${t.operation} AS BLOB))=length(${t.operation})
      AND ${t.operation} NOT GLOB '*[^a-z0-9.]*' AND ${t.operation} GLOB '[a-z]*.v[1-9]*'`,
    ),
    constraint(
      "idempotency_uuid",
      sql`typeof(${t.key})='text' AND length(CAST(${t.key} AS BLOB))=36
      AND ${t.key} GLOB '????????-????-[1-8]???-[89ab]???-????????????'
      AND length(replace(${t.key},'-',''))=32 AND ${t.key} NOT GLOB '*[^0-9a-f-]*'`,
    ),
    constraint(
      "request_digest",
      sql`typeof(${t.requestHash})='text' AND length(${t.requestHash})=64
      AND length(CAST(${t.requestHash} AS BLOB))=64 AND ${t.requestHash} NOT GLOB '*[^0-9a-f]*'`,
    ),
    constraint(
      "success_snapshot",
      sql`(${t.responseStatus}=204 AND ${t.responseBody} IS NULL) OR
      (${t.responseStatus} IN (200,201) AND typeof(${t.responseBody})='text'
      AND length(CAST(${t.responseBody} AS BLOB)) <= ${maxResponseBytes}
      AND instr(${t.responseBody},char(0))=0 AND json_valid(${t.responseBody}) AND json_type(${t.responseBody})='object')`,
    ),
    timestampRange(t.createdAt),
    timestampRange(t.expiresAt),
    constraint(
      "retention",
      sql`${t.expiresAt}-${t.createdAt} BETWEEN 1 AND ${maxRetentionMs}`,
    ),
  ],
);

// Migration 0006 marks expected conflicts before these disjoint checks.
// Every other attempted insert still fails, leaving no scratch rows.
export const writeAssertions = sqliteTable(
  "write_assertions",
  {
    failure: text("failure").notNull(),
  },
  (t) => [
    check("idempotency_precondition_failed", sql`${t.failure}<>'precondition'`),
    check("idempotency_invariant_failed", sql`${t.failure}='precondition'`),
  ],
);

// Each generation survives completion expiry and physical object deletion.
export const mediaIntents = sqliteTable(
  "media_intents",
  {
    objectKey: text("object_key").primaryKey(),
    generation: text("generation").notNull(),
    actorId: text("actor_id")
      .notNull()
      .references(() => staff.id, { onDelete: "restrict" }),
    operation: text("operation").notNull(),
    clientKey: text("client_key").notNull(),
    requestHash: text("request_hash").notNull(),
    sha256: text("sha256").notNull(),
    contentType: text("content_type", { enum: mediaTypes }).notNull(),
    sizeBytes: integer("size_bytes").notNull(),
    state: text("state", { enum: ["pending", "ready", "retired"] }).notNull(),
    reservedAt: date("reserved_at").notNull(),
    dueAt: date("due_at"),
    // NULL marks outstanding cleanup. Zero starts verification without assuming absence.
    absenceChecks: integer("absence_checks").default(0),
  },
  (t) => [
    uniqueIndex("media_pending_scope")
      .on(t.actorId, t.operation, t.clientKey)
      .where(sql`${t.state}='pending'`),
    index("media_due")
      .on(t.dueAt, t.objectKey)
      .where(sql`${t.dueAt} IS NOT NULL`),
    index("media_by_actor").on(t.actorId),
    index("media_cleanup_due")
      .on(t.dueAt, t.objectKey)
      .where(
        sql`(${t.state}='pending' OR ${t.absenceChecks} IS NULL) AND ${t.dueAt} IS NOT NULL`,
      ),
    index("media_verification_due")
      .on(t.dueAt, t.objectKey)
      .where(sql`${t.state}='retired' AND ${t.absenceChecks} IS NOT NULL`),
    constraint(
      "media_lifecycle",
      sql`(${t.state}='ready' AND ${t.dueAt} IS NULL) OR (${t.state} IN ('pending','retired') AND ${t.dueAt} IS NOT NULL)`,
    ),
    constraint(
      "media_identity",
      sql`length(${t.generation})=36 AND length(${t.clientKey})=36 AND length(${t.objectKey}) BETWEEN 1 AND 1024 AND ${t.objectKey} NOT IN ('.','..') AND ${t.objectKey} NOT GLOB '*[^a-zA-Z0-9._~-]*'`,
    ),
    constraint(
      "media_digests",
      sql`length(${t.requestHash})=64 AND length(${t.sha256})=64 AND ${t.requestHash} NOT GLOB '*[^0-9a-f]*' AND ${t.sha256} NOT GLOB '*[^0-9a-f]*'`,
    ),
    constraint("media_mime", sql`${t.contentType} IN ${mediaTypes}`),
    integerRange(t.sizeBytes, 1, maxMediaBytes),
    timestampRange(t.reservedAt),
    timestampRange(t.dueAt),
  ],
);
