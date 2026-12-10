-- What each app role may do with vault items, locks and escrow copies. See docs/database.html section 3.
GRANT USAGE ON SCHEMA vault, timelock, escrow TO wfi_api, wfi_worker;
--> statement-breakpoint
-- The api creates and locks items; removing them is the worker's job.
GRANT SELECT, INSERT, UPDATE ON vault.items TO wfi_api;
--> statement-breakpoint
-- Locks are written once and never changed.
GRANT SELECT, INSERT ON timelock.locks TO wfi_api;
--> statement-breakpoint
-- The api may add a spare copy of T, but never read one back.
GRANT INSERT ON escrow.shares TO wfi_api;
--> statement-breakpoint
-- The worker clears unfinished uploads, and later runs deletions and releases.
GRANT SELECT, DELETE ON vault.items TO wfi_worker;
--> statement-breakpoint
GRANT SELECT ON timelock.locks, escrow.shares TO wfi_worker;
