-- The worker emails people when an item unlocks: it needs their address, and may mark the item as told.
GRANT SELECT (id, email) ON account.users TO wfi_worker;
--> statement-breakpoint
GRANT UPDATE (unlock_notified_at) ON vault.items TO wfi_worker;
