CREATE TABLE `categories` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`normalized_name` text NOT NULL,
	`description` text,
	`sort_order` integer NOT NULL,
	`version` integer DEFAULT 1 NOT NULL,
	`created_at` integer NOT NULL,
	`last_updated_at` integer NOT NULL,
	`deleted_at` integer,
	CONSTRAINT "display_name" CHECK(typeof("categories"."name")='text' AND "categories"."name"=trim("categories"."name") AND length("categories"."name") BETWEEN 1 AND 100),
	CONSTRAINT "search_key" CHECK(typeof("categories"."normalized_name")='text'),
	CONSTRAINT "description_length" CHECK(length("categories"."description") BETWEEN 1 AND 1000),
	CONSTRAINT "sort_order_range" CHECK(typeof("categories"."sort_order")='integer' AND "categories"."sort_order" BETWEEN 0 AND 9007199254740991),
	CONSTRAINT "version_range" CHECK(typeof("categories"."version")='integer' AND "categories"."version" BETWEEN 1 AND 9007199254740991),
	CONSTRAINT "created_at_range" CHECK(typeof("categories"."created_at")='integer' AND "categories"."created_at" BETWEEN 0 AND 253402300799999),
	CONSTRAINT "last_updated_at_range" CHECK(typeof("categories"."last_updated_at")='integer' AND "categories"."last_updated_at" BETWEEN 0 AND 253402300799999),
	CONSTRAINT "deleted_at_range" CHECK("categories"."deleted_at" IS NULL OR (typeof("categories"."deleted_at")='integer' AND "categories"."deleted_at" BETWEEN 0 AND 253402300799999)),
	CONSTRAINT "chronology" CHECK("categories"."created_at" <= "categories"."last_updated_at" AND
      ("categories"."version" > 1 OR "categories"."created_at" = "categories"."last_updated_at") AND
      ("categories"."deleted_at" IS NULL OR "categories"."deleted_at" BETWEEN "categories"."created_at" AND "categories"."last_updated_at"))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `active_category_name` ON `categories` (`normalized_name`) WHERE "categories"."deleted_at" IS NULL;--> statement-breakpoint
CREATE INDEX `active_category_order` ON `categories` (`sort_order`,`id`) WHERE "categories"."deleted_at" IS NULL;--> statement-breakpoint
CREATE TABLE `media_assets` (
	`key` text PRIMARY KEY NOT NULL,
	`content_type` text NOT NULL,
	`size_bytes` integer NOT NULL,
	`created_by_user_id` text NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`created_by_user_id`) REFERENCES `staff_users`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "asset_key" CHECK(length("media_assets"."key") > 0 AND "media_assets"."key" NOT IN ('.','..') AND "media_assets"."key" NOT GLOB '*[^a-zA-Z0-9._~-]*'),
	CONSTRAINT "asset_type" CHECK("media_assets"."content_type" IN ('image/jpeg', 'image/png', 'image/webp')),
	CONSTRAINT "size_bytes_range" CHECK(typeof("media_assets"."size_bytes")='integer' AND "media_assets"."size_bytes" BETWEEN 1 AND 2097152),
	CONSTRAINT "created_at_range" CHECK(typeof("media_assets"."created_at")='integer' AND "media_assets"."created_at" BETWEEN 0 AND 253402300799999)
);
--> statement-breakpoint
CREATE INDEX `assets_by_creator` ON `media_assets` (`created_by_user_id`);--> statement-breakpoint
CREATE TABLE `menu_order` (
	`id` integer PRIMARY KEY NOT NULL,
	`order_version` integer DEFAULT 1 NOT NULL,
	`last_updated_at` integer NOT NULL,
	CONSTRAINT "singleton" CHECK("menu_order"."id" = 1),
	CONSTRAINT "order_version_range" CHECK(typeof("menu_order"."order_version")='integer' AND "menu_order"."order_version" BETWEEN 1 AND 9007199254740991),
	CONSTRAINT "last_updated_at_range" CHECK(typeof("menu_order"."last_updated_at")='integer' AND "menu_order"."last_updated_at" BETWEEN 0 AND 253402300799999)
);
--> statement-breakpoint
CREATE TABLE `product_inventory` (
	`product_id` text PRIMARY KEY NOT NULL,
	`is_enabled` integer NOT NULL,
	`unit` text NOT NULL,
	`stock_quantity_scaled` integer NOT NULL,
	`minimum_stock_scaled` integer,
	FOREIGN KEY (`product_id`) REFERENCES `products`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "is_enabled_range" CHECK(typeof("product_inventory"."is_enabled")='integer' AND "product_inventory"."is_enabled" BETWEEN 0 AND 1),
	CONSTRAINT "inventory_unit" CHECK("product_inventory"."unit" IN ('unit', 'pair', 'kg', 'g', 'l', 'ml')),
	CONSTRAINT "stock_quantity_scaled_range" CHECK(typeof("product_inventory"."stock_quantity_scaled")='integer' AND "product_inventory"."stock_quantity_scaled" BETWEEN 0 AND 8796093022208000),
	CONSTRAINT "minimum_stock_scaled_range" CHECK("product_inventory"."minimum_stock_scaled" IS NULL OR (typeof("product_inventory"."minimum_stock_scaled")='integer' AND "product_inventory"."minimum_stock_scaled" BETWEEN 0 AND 8796093022208000)),
	CONSTRAINT "whole_quantities" CHECK("product_inventory"."unit" NOT IN ('unit','pair') OR
    ("product_inventory"."stock_quantity_scaled" % 1000 = 0 AND ("product_inventory"."minimum_stock_scaled" IS NULL OR "product_inventory"."minimum_stock_scaled" % 1000 = 0)))
);
--> statement-breakpoint
CREATE TABLE `product_menu` (
	`product_id` text PRIMARY KEY NOT NULL,
	`is_enabled` integer NOT NULL,
	`is_available` integer DEFAULT true NOT NULL,
	FOREIGN KEY (`product_id`) REFERENCES `products`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "is_enabled_range" CHECK(typeof("product_menu"."is_enabled")='integer' AND "product_menu"."is_enabled" BETWEEN 0 AND 1),
	CONSTRAINT "is_available_range" CHECK(typeof("product_menu"."is_available")='integer' AND "product_menu"."is_available" BETWEEN 0 AND 1)
);
--> statement-breakpoint
CREATE TABLE `products` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`normalized_name` text NOT NULL,
	`description` text,
	`sort_order` integer NOT NULL,
	`version` integer DEFAULT 1 NOT NULL,
	`created_at` integer NOT NULL,
	`last_updated_at` integer NOT NULL,
	`deleted_at` integer,
	`category_id` text,
	`subtitle` text,
	`image_key` text,
	`image_url` text,
	`purchase_price` integer,
	`sale_price` integer,
	FOREIGN KEY (`category_id`) REFERENCES `categories`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`image_key`) REFERENCES `media_assets`(`key`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "display_name" CHECK(typeof("products"."name")='text' AND "products"."name"=trim("products"."name") AND length("products"."name") BETWEEN 1 AND 100),
	CONSTRAINT "search_key" CHECK(typeof("products"."normalized_name")='text'),
	CONSTRAINT "description_length" CHECK(length("products"."description") BETWEEN 1 AND 1000),
	CONSTRAINT "sort_order_range" CHECK(typeof("products"."sort_order")='integer' AND "products"."sort_order" BETWEEN 0 AND 9007199254740991),
	CONSTRAINT "version_range" CHECK(typeof("products"."version")='integer' AND "products"."version" BETWEEN 1 AND 9007199254740991),
	CONSTRAINT "created_at_range" CHECK(typeof("products"."created_at")='integer' AND "products"."created_at" BETWEEN 0 AND 253402300799999),
	CONSTRAINT "last_updated_at_range" CHECK(typeof("products"."last_updated_at")='integer' AND "products"."last_updated_at" BETWEEN 0 AND 253402300799999),
	CONSTRAINT "deleted_at_range" CHECK("products"."deleted_at" IS NULL OR (typeof("products"."deleted_at")='integer' AND "products"."deleted_at" BETWEEN 0 AND 253402300799999)),
	CONSTRAINT "chronology" CHECK("products"."created_at" <= "products"."last_updated_at" AND
      ("products"."version" > 1 OR "products"."created_at" = "products"."last_updated_at") AND
      ("products"."deleted_at" IS NULL OR "products"."deleted_at" BETWEEN "products"."created_at" AND "products"."last_updated_at")),
	CONSTRAINT "subtitle_length" CHECK(length("products"."subtitle") BETWEEN 1 AND 150),
	CONSTRAINT "paired_image" CHECK(("products"."image_key" IS NULL) = ("products"."image_url" IS NULL)),
	CONSTRAINT "purchase_price_range" CHECK("products"."purchase_price" IS NULL OR (typeof("products"."purchase_price")='integer' AND "products"."purchase_price" BETWEEN 0 AND 9007199254740991)),
	CONSTRAINT "sale_price_range" CHECK("products"."sale_price" IS NULL OR (typeof("products"."sale_price")='integer' AND "products"."sale_price" BETWEEN 0 AND 9007199254740991))
);
--> statement-breakpoint
CREATE INDEX `products_by_category` ON `products` (`category_id`,`deleted_at`,`sort_order`,`id`);--> statement-breakpoint
CREATE INDEX `active_product_name` ON `products` (`normalized_name`,`id`) WHERE "products"."deleted_at" IS NULL;--> statement-breakpoint
CREATE INDEX `products_by_image` ON `products` (`image_key`) WHERE "products"."image_key" IS NOT NULL;