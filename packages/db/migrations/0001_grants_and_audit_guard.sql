-- What each app role may do. See docs/database.html section 3.
GRANT USAGE ON SCHEMA account, audit TO wfi_api, wfi_worker;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA account TO wfi_api;
--> statement-breakpoint
-- The worker only cleans up expired sign-in links and sessions.
GRANT SELECT, DELETE ON account.sessions, account.sign_in_tokens TO wfi_worker;
--> statement-breakpoint
-- Audit events can be added but never read, changed or removed by the apps.
GRANT INSERT ON audit.events TO wfi_api, wfi_worker;
--> statement-breakpoint
CREATE FUNCTION audit.refuse_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'audit.events is insert-only';
END;
$$;
--> statement-breakpoint
CREATE TRIGGER events_insert_only
  BEFORE UPDATE OR DELETE ON audit.events
  FOR EACH ROW EXECUTE FUNCTION audit.refuse_change();
--> statement-breakpoint
CREATE TRIGGER events_no_truncate
  BEFORE TRUNCATE ON audit.events
  FOR EACH STATEMENT EXECUTE FUNCTION audit.refuse_change();
