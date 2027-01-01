CREATE TABLE `media_intents` (
	`object_key` text PRIMARY KEY NOT NULL,
	`generation` text NOT NULL,
	`actor_id` text NOT NULL,
	`operation` text NOT NULL,
	`client_key` text NOT NULL,
	`request_hash` text NOT NULL,
	`sha256` text NOT NULL,
	`content_type` text NOT NULL,
	`size_bytes` integer NOT NULL,
	`state` text NOT NULL,
	`reserved_at` integer NOT NULL,
	`due_at` integer,
	FOREIGN KEY (`actor_id`) REFERENCES `staff_users`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "media_lifecycle" CHECK(("media_intents"."state"='ready' AND "media_intents"."due_at" IS NULL) OR ("media_intents"."state" IN ('pending','retired') AND "media_intents"."due_at" IS NOT NULL)),
	CONSTRAINT "media_identity" CHECK(length("media_intents"."generation")=36 AND length("media_intents"."client_key")=36 AND length("media_intents"."object_key") BETWEEN 1 AND 1024 AND "media_intents"."object_key" NOT IN ('.','..') AND "media_intents"."object_key" NOT GLOB '*[^a-zA-Z0-9._~-]*'),
	CONSTRAINT "media_digests" CHECK(length("media_intents"."request_hash")=64 AND length("media_intents"."sha256")=64 AND "media_intents"."request_hash" NOT GLOB '*[^0-9a-f]*' AND "media_intents"."sha256" NOT GLOB '*[^0-9a-f]*'),
	CONSTRAINT "media_mime" CHECK("media_intents"."content_type" IN ('image/jpeg', 'image/png', 'image/webp')),
	CONSTRAINT "size_bytes_range" CHECK(typeof("media_intents"."size_bytes")='integer' AND "media_intents"."size_bytes" BETWEEN 1 AND 2097152),
	CONSTRAINT "reserved_at_range" CHECK(typeof("media_intents"."reserved_at")='integer' AND "media_intents"."reserved_at" BETWEEN 0 AND 253402300799999),
	CONSTRAINT "due_at_range" CHECK("media_intents"."due_at" IS NULL OR (typeof("media_intents"."due_at")='integer' AND "media_intents"."due_at" BETWEEN 0 AND 253402300799999))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `media_pending_scope` ON `media_intents` (`actor_id`,`operation`,`client_key`) WHERE "media_intents"."state"='pending';--> statement-breakpoint
CREATE INDEX `media_due` ON `media_intents` (`due_at`,`object_key`) WHERE "media_intents"."due_at" IS NOT NULL;--> statement-breakpoint
CREATE INDEX `media_by_actor` ON `media_intents` (`actor_id`);