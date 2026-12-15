-- Notes and deletion requests. See docs/database.html sections 3, 7 and 9.
GRANT USAGE ON SCHEMA notes, deletion TO wfi_api, wfi_worker;
--> statement-breakpoint
-- The api creates notes and records the first opening and a pending deletion.
-- It never changes a message or a token hash, and never deletes a note.
GRANT SELECT, INSERT ON notes.notes TO wfi_api;
--> statement-breakpoint
GRANT UPDATE (status, opened_at) ON notes.notes TO wfi_api;
--> statement-breakpoint
GRANT SELECT, INSERT ON deletion.requests TO wfi_api;
--> statement-breakpoint
GRANT UPDATE (cancelled_at) ON deletion.requests TO wfi_api;
--> statement-breakpoint
-- The worker removes what has run its course: the note, then its spare copy, then its lock.
GRANT SELECT, DELETE ON notes.notes TO wfi_worker;
--> statement-breakpoint
GRANT DELETE ON timelock.locks, escrow.shares TO wfi_worker;
--> statement-breakpoint
GRANT SELECT ON deletion.requests TO wfi_worker;
--> statement-breakpoint
GRANT UPDATE (completed_at) ON deletion.requests TO wfi_worker;
