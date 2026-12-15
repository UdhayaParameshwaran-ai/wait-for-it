CREATE SCHEMA "emergency";
--> statement-breakpoint
CREATE TABLE "escrow"."releases" (
	"id" uuid PRIMARY KEY NOT NULL,
	"lock_id" uuid NOT NULL,
	"reason" text NOT NULL,
	"emergency_request_id" uuid,
	"time_share" "bytea" NOT NULL,
	"released_at" timestamp with time zone NOT NULL,
	CONSTRAINT "releases_lock_id_unique" UNIQUE("lock_id"),
	CONSTRAINT "releases_reason_check" CHECK (("escrow"."releases"."reason" = 'emergency' and "escrow"."releases"."emergency_request_id" is not null)
        or ("escrow"."releases"."reason" = 'drand_unavailable' and "escrow"."releases"."emergency_request_id" is null))
);
--> statement-breakpoint
CREATE TABLE "emergency"."messages" (
	"id" uuid PRIMARY KEY NOT NULL,
	"request_id" uuid NOT NULL,
	"author" text NOT NULL,
	"body" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "messages_author_check" CHECK ("emergency"."messages"."author" in ('user', 'reviewer', 'ai'))
);
--> statement-breakpoint
CREATE TABLE "emergency"."requests" (
	"id" uuid PRIMARY KEY NOT NULL,
	"item_id" uuid NOT NULL,
	"status" text NOT NULL,
	"reason_category" text NOT NULL,
	"answer_due_at" timestamp with time zone NOT NULL,
	"ai_recommendation" text,
	"decided_by" uuid,
	"decided_at" timestamp with time zone,
	"decision_note" text,
	"release_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "requests_status_check" CHECK ("emergency"."requests"."status" in ('submitted', 'in_review', 'approved', 'refused', 'cancelled', 'released')),
	CONSTRAINT "requests_decision_check" CHECK (("emergency"."requests"."status" not in ('approved', 'refused', 'released') or "emergency"."requests"."decided_by" is not null)
        and ("emergency"."requests"."status" not in ('approved', 'released') or "emergency"."requests"."release_at" is not null))
);
--> statement-breakpoint
ALTER TABLE "escrow"."releases" ADD CONSTRAINT "releases_lock_id_locks_id_fk" FOREIGN KEY ("lock_id") REFERENCES "timelock"."locks"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "escrow"."releases" ADD CONSTRAINT "releases_emergency_request_id_requests_id_fk" FOREIGN KEY ("emergency_request_id") REFERENCES "emergency"."requests"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "emergency"."messages" ADD CONSTRAINT "messages_request_id_requests_id_fk" FOREIGN KEY ("request_id") REFERENCES "emergency"."requests"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "emergency"."requests" ADD CONSTRAINT "requests_item_id_items_id_fk" FOREIGN KEY ("item_id") REFERENCES "vault"."items"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "emergency"."requests" ADD CONSTRAINT "requests_decided_by_users_id_fk" FOREIGN KEY ("decided_by") REFERENCES "account"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "messages_request_idx" ON "emergency"."messages" USING btree ("request_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "requests_one_active_idx" ON "emergency"."requests" USING btree ("item_id") WHERE "emergency"."requests"."status" in ('submitted', 'in_review', 'approved');--> statement-breakpoint
CREATE INDEX "requests_queue_idx" ON "emergency"."requests" USING btree ("status","answer_due_at");