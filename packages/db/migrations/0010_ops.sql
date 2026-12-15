CREATE SCHEMA "ops";
--> statement-breakpoint
CREATE TABLE "ops"."alerts" (
	"key" text PRIMARY KEY NOT NULL,
	"raised_at" timestamp with time zone NOT NULL,
	"resolved_at" timestamp with time zone,
	"detail" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "ops"."checks" (
	"id" uuid PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"ok" boolean NOT NULL,
	"detail" text DEFAULT '' NOT NULL,
	"checked_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "checks_name_time_idx" ON "ops"."checks" USING btree ("name","checked_at" DESC NULLS LAST);