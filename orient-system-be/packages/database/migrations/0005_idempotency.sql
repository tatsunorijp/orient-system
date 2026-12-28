CREATE TABLE `idempotency_records` (
	`actor_id` text NOT NULL,
	`operation` text NOT NULL,
	`key` text NOT NULL,
	`request_hash` text NOT NULL,
	`response_status` integer NOT NULL,
	`response_body` text,
	`created_at` integer NOT NULL,
	`expires_at` integer NOT NULL,
	PRIMARY KEY(`actor_id`, `operation`, `key`),
	FOREIGN KEY (`actor_id`) REFERENCES `staff_users`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "operation_name" CHECK(typeof("idempotency_records"."operation")='text'
      AND length("idempotency_records"."operation") BETWEEN 1 AND 100
      AND length(CAST("idempotency_records"."operation" AS BLOB))=length("idempotency_records"."operation")
      AND "idempotency_records"."operation" NOT GLOB '*[^a-z0-9.]*' AND "idempotency_records"."operation" GLOB '[a-z]*.v[1-9]*'),
	CONSTRAINT "idempotency_uuid" CHECK(typeof("idempotency_records"."key")='text' AND length(CAST("idempotency_records"."key" AS BLOB))=36
      AND "idempotency_records"."key" GLOB '????????-????-[1-8]???-[89ab]???-????????????'
      AND length(replace("idempotency_records"."key",'-',''))=32 AND "idempotency_records"."key" NOT GLOB '*[^0-9a-f-]*'),
	CONSTRAINT "request_digest" CHECK(typeof("idempotency_records"."request_hash")='text' AND length("idempotency_records"."request_hash")=64
      AND length(CAST("idempotency_records"."request_hash" AS BLOB))=64 AND "idempotency_records"."request_hash" NOT GLOB '*[^0-9a-f]*'),
	CONSTRAINT "success_snapshot" CHECK(("idempotency_records"."response_status"=204 AND "idempotency_records"."response_body" IS NULL) OR
      ("idempotency_records"."response_status" IN (200,201) AND typeof("idempotency_records"."response_body")='text'
      AND length(CAST("idempotency_records"."response_body" AS BLOB)) <= 65536
      AND instr("idempotency_records"."response_body",char(0))=0 AND json_valid("idempotency_records"."response_body") AND json_type("idempotency_records"."response_body")='object')),
	CONSTRAINT "created_at_range" CHECK(typeof("idempotency_records"."created_at")='integer' AND "idempotency_records"."created_at" BETWEEN 0 AND 253402300799999),
	CONSTRAINT "expires_at_range" CHECK(typeof("idempotency_records"."expires_at")='integer' AND "idempotency_records"."expires_at" BETWEEN 0 AND 253402300799999),
	CONSTRAINT "retention" CHECK("idempotency_records"."expires_at"-"idempotency_records"."created_at" BETWEEN 1 AND 2592000000)
);
--> statement-breakpoint
CREATE INDEX `idempotency_expiry` ON `idempotency_records` (`expires_at`);--> statement-breakpoint
CREATE TABLE `write_assertions` (
	`failure` text NOT NULL,
	CONSTRAINT "idempotency_precondition_failed" CHECK("write_assertions"."failure"<>'precondition'),
	CONSTRAINT "idempotency_invariant_failed" CHECK("write_assertions"."failure"='precondition')
);
