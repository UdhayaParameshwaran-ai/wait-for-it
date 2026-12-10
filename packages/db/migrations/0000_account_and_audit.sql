-- Case-insensitive emails. citext is a trusted extension, so the database owner may add it.
CREATE EXTENSION IF NOT EXISTS citext;
--> statement-breakpoint
CREATE SCHEMA "account";
--> statement-breakpoint
CREATE SCHEMA "audit";
--> statement-breakpoint
CREATE TABLE "account"."auth_identities" (
	"id" uuid PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"provider" text NOT NULL,
	"provider_subject" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "auth_identities_provider_subject_key" UNIQUE("provider","provider_subject"),
	CONSTRAINT "auth_identities_user_provider_key" UNIQUE("user_id","provider"),
	CONSTRAINT "auth_identities_provider_check" CHECK ("account"."auth_identities"."provider" in ('email', 'google')),
	CONSTRAINT "auth_identities_subject_check" CHECK (("account"."auth_identities"."provider" = 'google') = ("account"."auth_identities"."provider_subject" is not null))
);
--> statement-breakpoint
CREATE TABLE "account"."sessions" (
	"id" uuid PRIMARY KEY NOT NULL,
	"token_hash" "bytea" NOT NULL,
	"user_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"recent_auth_at" timestamp with time zone NOT NULL,
	"device_label" text NOT NULL,
	CONSTRAINT "sessions_token_hash_unique" UNIQUE("token_hash")
);
--> statement-breakpoint
CREATE TABLE "account"."sign_in_tokens" (
	"token_hash" "bytea" PRIMARY KEY NOT NULL,
	"email" "citext" NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"used_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "account"."users" (
	"id" uuid PRIMARY KEY NOT NULL,
	"email" "citext" NOT NULL,
	"email_verified_at" timestamp with time zone,
	"role" text DEFAULT 'user' NOT NULL,
	"vault_setup_at" timestamp with time zone,
	"last_recovery_check_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "users_email_unique" UNIQUE("email"),
	CONSTRAINT "users_role_check" CHECK ("account"."users"."role" in ('user', 'owner'))
);
--> statement-breakpoint
CREATE TABLE "account"."vault_keys" (
	"user_id" uuid PRIMARY KEY NOT NULL,
	"kdf_algorithm" text NOT NULL,
	"kdf_params" jsonb NOT NULL,
	"kdf_salt" "bytea" NOT NULL,
	"master_key_by_password" "bytea" NOT NULL,
	"master_key_by_recovery" "bytea" NOT NULL,
	"password_proof_hash" "bytea" NOT NULL,
	"key_version" integer DEFAULT 1 NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "audit"."events" (
	"id" uuid PRIMARY KEY NOT NULL,
	"occurred_at" timestamp with time zone DEFAULT now() NOT NULL,
	"actor_type" text NOT NULL,
	"actor_id" uuid,
	"action" text NOT NULL,
	"target_type" text,
	"target_id" uuid,
	"outcome" text NOT NULL,
	"request_id" text,
	"details" jsonb DEFAULT '{}'::jsonb NOT NULL,
	CONSTRAINT "events_actor_type_check" CHECK ("audit"."events"."actor_type" in ('user', 'owner', 'system', 'ai', 'anonymous')),
	CONSTRAINT "events_outcome_check" CHECK ("audit"."events"."outcome" in ('success', 'denied', 'failed'))
);
--> statement-breakpoint
ALTER TABLE "account"."auth_identities" ADD CONSTRAINT "auth_identities_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "account"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "account"."sessions" ADD CONSTRAINT "sessions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "account"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "account"."vault_keys" ADD CONSTRAINT "vault_keys_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "account"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "sessions_user_id_idx" ON "account"."sessions" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "sessions_expires_at_idx" ON "account"."sessions" USING btree ("expires_at");--> statement-breakpoint
CREATE INDEX "sign_in_tokens_expires_at_idx" ON "account"."sign_in_tokens" USING btree ("expires_at");--> statement-breakpoint
CREATE INDEX "sign_in_tokens_email_idx" ON "account"."sign_in_tokens" USING btree ("email","created_at");--> statement-breakpoint
CREATE INDEX "events_target_idx" ON "audit"."events" USING btree ("target_type","target_id","occurred_at");--> statement-breakpoint
CREATE INDEX "events_actor_idx" ON "audit"."events" USING btree ("actor_id","occurred_at");