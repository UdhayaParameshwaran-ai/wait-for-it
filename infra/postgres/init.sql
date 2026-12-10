-- Runs once, when the local database volume is first created.
-- Production creates the same roles through its own setup, with real secrets.
-- Everything else (schemas, tables, grants) is done by `pnpm db:migrate` as wfi_migrator.

-- Owns every schema; the only role that may change table structure.
CREATE ROLE wfi_migrator LOGIN PASSWORD 'wfi_migrator_local';
-- Used by the API. Migrations grant it access table by table.
CREATE ROLE wfi_api LOGIN PASSWORD 'wfi_api_local';
-- Used by the worker. Migrations grant it access table by table.
CREATE ROLE wfi_worker LOGIN PASSWORD 'wfi_worker_local';

CREATE DATABASE waitforit OWNER wfi_migrator;
