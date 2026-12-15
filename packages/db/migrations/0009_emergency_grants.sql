-- Emergency access. See docs/database.html sections 3, 8 and 10.
GRANT USAGE ON SCHEMA emergency TO wfi_api, wfi_worker;
--> statement-breakpoint
-- The api takes requests and records decisions (reviewers use the api too). It never deletes one.
GRANT SELECT, INSERT ON emergency.requests TO wfi_api;
--> statement-breakpoint
GRANT UPDATE (status, decided_by, decided_at, decision_note, release_at, updated_at) ON emergency.requests TO wfi_api;
--> statement-breakpoint
GRANT SELECT, INSERT ON emergency.messages TO wfi_api;
--> statement-breakpoint
-- The worker releases an approved request, clears old reasons, and removes requests with their item.
GRANT SELECT, DELETE ON emergency.requests TO wfi_worker;
--> statement-breakpoint
GRANT UPDATE (status, updated_at) ON emergency.requests TO wfi_worker;
--> statement-breakpoint
GRANT SELECT, DELETE ON emergency.messages TO wfi_worker;
--> statement-breakpoint
-- Releases: only the worker creates or removes one; the api reads it to hand T to the owner.
GRANT SELECT ON escrow.releases TO wfi_api;
--> statement-breakpoint
GRANT SELECT, INSERT, DELETE ON escrow.releases TO wfi_worker;
