CREATE SCHEMA "deletion";
--> statement-breakpoint
CREATE SCHEMA "notes";
--> statement-breakpoint
CREATE TABLE "deletion"."requests" (
	"id" uuid PRIMARY KEY NOT NULL,
	"target_type" text NOT NULL,
	"target_id" uuid NOT NULL,
	"requested_by" uuid,
	"requested_at" timestamp with time zone NOT NULL,
	"execute_at" timestamp with time zone NOT NULL,
	"cancelled_at" timestamp with time zone,
	"completed_at" timestamp with time zone,
	CONSTRAINT "requests_target_type_check" CHECK ("deletion"."requests"."target_type" in ('vault_item', 'note', 'account')),
	CONSTRAINT "requests_wait_check" CHECK ("deletion"."requests"."execute_at" > "deletion"."requests"."requested_at"),
	CONSTRAINT "requests_outcome_check" CHECK ("deletion"."requests"."cancelled_at" is null or "deletion"."requests"."completed_at" is null)
);
--> statement-breakpoint
CREATE TABLE "notes"."notes" (
	"id" uuid PRIMARY KEY NOT NULL,
	"status" text NOT NULL,
	"lock_id" uuid NOT NULL,
	"ciphertext" "bytea" NOT NULL,
	"delete_token_hash" "bytea" NOT NULL,
	"opened_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "notes_lock_id_unique" UNIQUE("lock_id"),
	CONSTRAINT "notes_status_check" CHECK ("notes"."notes"."status" in ('active', 'deletion_pending')),
	CONSTRAINT "notes_ciphertext_check" CHECK (octet_length("notes"."notes"."ciphertext") > 0),
	CONSTRAINT "notes_delete_token_hash_check" CHECK (octet_length("notes"."notes"."delete_token_hash") = 32)
);
--> statement-breakpoint
ALTER TABLE "notes"."notes" ADD CONSTRAINT "notes_lock_id_locks_id_fk" FOREIGN KEY ("lock_id") REFERENCES "timelock"."locks"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "requests_one_pending_idx" ON "deletion"."requests" USING btree ("target_type","target_id") WHERE "deletion"."requests"."cancelled_at" is null and "deletion"."requests"."completed_at" is null;--> statement-breakpoint
CREATE INDEX "requests_execute_at_idx" ON "deletion"."requests" USING btree ("execute_at") WHERE "deletion"."requests"."cancelled_at" is null and "deletion"."requests"."completed_at" is null;