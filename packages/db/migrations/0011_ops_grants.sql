-- Operations records belong to the worker alone. The api never needs to see them.
GRANT USAGE ON SCHEMA ops TO wfi_worker;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON ops.alerts TO wfi_worker;
--> statement-breakpoint
GRANT SELECT, INSERT, DELETE ON ops.checks TO wfi_worker;
