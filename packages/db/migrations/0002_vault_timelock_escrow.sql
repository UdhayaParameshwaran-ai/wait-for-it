CREATE SCHEMA "escrow";
--> statement-breakpoint
CREATE SCHEMA "timelock";
--> statement-breakpoint
CREATE SCHEMA "vault";
--> statement-breakpoint
CREATE TABLE "escrow"."shares" (
	"lock_id" uuid PRIMARY KEY NOT NULL,
	"ciphertext" "bytea" NOT NULL,
	"escrow_key_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "timelock"."locks" (
	"id" uuid PRIMARY KEY NOT NULL,
	"format_version" smallint NOT NULL,
	"tlock_time_share" text NOT NULL,
	"drand_chain" text NOT NULL,
	"drand_round" bigint NOT NULL,
	"unlock_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "locks_unlock_after_created_check" CHECK ("timelock"."locks"."unlock_at" > "timelock"."locks"."created_at")
);
--> statement-breakpoint
CREATE TABLE "vault"."items" (
	"id" uuid PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"status" text NOT NULL,
	"lock_id" uuid,
	"size_bytes" bigint NOT NULL,
	"storage_key" text NOT NULL,
	"content_sha256" "bytea",
	"encrypted_meta" "bytea",
	"wrapped_user_share" "bytea",
	"upload_expires_at" timestamp with time zone,
	"unlock_notified_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "items_lock_id_unique" UNIQUE("lock_id"),
	CONSTRAINT "items_storage_key_unique" UNIQUE("storage_key"),
	CONSTRAINT "items_status_check" CHECK ("vault"."items"."status" in ('uploading', 'locked', 'deletion_pending')),
	CONSTRAINT "items_size_check" CHECK ("vault"."items"."size_bytes" > 0),
	CONSTRAINT "items_uploading_check" CHECK ("vault"."items"."status" <> 'uploading' or "vault"."items"."upload_expires_at" is not null),
	CONSTRAINT "items_locked_check" CHECK ("vault"."items"."status" <> 'locked' or ("vault"."items"."lock_id" is not null and "vault"."items"."encrypted_meta" is not null and "vault"."items"."wrapped_user_share" is not null and "vault"."items"."content_sha256" is not null))
);
--> statement-breakpoint
ALTER TABLE "escrow"."shares" ADD CONSTRAINT "shares_lock_id_locks_id_fk" FOREIGN KEY ("lock_id") REFERENCES "timelock"."locks"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vault"."items" ADD CONSTRAINT "items_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "account"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vault"."items" ADD CONSTRAINT "items_lock_id_locks_id_fk" FOREIGN KEY ("lock_id") REFERENCES "timelock"."locks"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "locks_unlock_at_idx" ON "timelock"."locks" USING btree ("unlock_at");--> statement-breakpoint
CREATE INDEX "items_user_created_idx" ON "vault"."items" USING btree ("user_id","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "items_upload_expires_idx" ON "vault"."items" USING btree ("upload_expires_at") WHERE "vault"."items"."status" = 'uploading';