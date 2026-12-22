# Wait For It

Lock things away until the time is right: passwords, notes and small files that
cannot be opened early, not even by you. Plus account-free timed notes.

Product and design documents live in [`docs/`](docs/):

- [Vision and MVP](docs/vision-mvp.html)
- [Architecture](docs/architecture.html)
- [Database design](docs/database.html)
- [Operations runbook](docs/operations.html)
- [Security checklist](docs/security-checklist.html)

## Layout

| Folder               | What it is                                                             |
| -------------------- | ---------------------------------------------------------------------- |
| `apps/api`           | Fastify API (modules: routes → service → repository) and migrations    |
| `apps/worker`        | Background jobs on pg-boss                                             |
| `apps/web`           | React web app (Vite)                                                   |
| `packages/crypto`    | All encryption: keys, recovery codes, time-lock, escrow, export format |
| `packages/contracts` | Request and response schemas shared by web and API                     |
| `packages/server`    | Config, logging, errors, database and ids shared by api and worker     |
| `tools/opener`       | `wfi-open`: opens an exported item without our servers                 |
| `packages/config`    | Shared TypeScript settings                                             |
| `infra`              | Local Docker setup and the Dockerfile                                  |

## Run it locally

You need Node 24, pnpm 12 (`corepack enable`) and Docker.

```sh
pnpm install
docker compose -f infra/compose.yaml up -d   # PostgreSQL, MinIO, Mailpit

cp apps/api/.env.example apps/api/.env
cp apps/worker/.env.example apps/worker/.env
cp packages/db/.env.example packages/db/.env

pnpm db:migrate   # creates job queues and tables, as the migrator role
pnpm dev          # api on :3000, web on :5173, worker
```

Open http://localhost:5173. The web dev server forwards `/v1` and `/health` to the API,
so the browser only ever talks to one origin.

| Local service | Address                                        |
| ------------- | ---------------------------------------------- |
| Web           | http://localhost:5173                          |
| API docs      | http://localhost:3000/docs (not in production) |
| Mailpit       | http://localhost:8025 (emails sent locally)    |
| MinIO console | http://localhost:9001                          |

All passwords in `infra/` and `.env.example` files are throwaway local values.

## Checks

```sh
pnpm format:check && pnpm lint && pnpm typecheck && pnpm test && pnpm build
```

Tests that touch the database start their own PostgreSQL in Docker, so Docker must be running.

End-to-end tests drive Chrome through the real stack. With the local services up and migrated:

```sh
pnpm --filter @wfi/web test:e2e   # starts the api and web dev servers if they aren't running
```

CI runs all of these, builds both images and scans for secrets.

## Database changes

Edit the tables in `packages/db/src/schema`, then generate a migration and review the SQL:

```sh
pnpm --filter @wfi/db db:generate --name=what_changed
```

Grants, triggers and other hand-written SQL go in a custom migration
(`db:generate --custom --name=...`). Write the database test first (see CONTRIBUTING).

## Google sign-in

Optional. Create an OAuth client (type "Web application") in Google Cloud, add
`http://localhost:5173/v1/auth/google/callback` as a redirect URI, and set
`GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` in `apps/api/.env`.

## Opening an export without us

Every item can be downloaded as an export file. The open-source opener needs only that
file, the vault password (or recovery code) and the public drand network:

```sh
pnpm --filter @wfi/opener build
node tools/opener/dist/cli.js my-item.json            # asks for the vault password
node tools/opener/dist/cli.js my-item.json --recovery-code
```

`dist/cli.js` is a single file with no dependencies; keep a copy with your exports.

## Crypto tests

`packages/crypto` checks itself against published test vectors (RFC 5869, the Argon2
reference vector), against independent implementations, and against a golden v1 export
(`packages/crypto/fixtures`) that must keep opening forever. One test talks to the real
drand network and is off by default:

```sh
WFI_NETWORK_TESTS=1 pnpm --filter @wfi/crypto test
```

## Database roles

| Role           | Used by           | May                                                    |
| -------------- | ----------------- | ------------------------------------------------------ |
| `wfi_migrator` | `pnpm db:migrate` | Own every schema; the only role that changes structure |
| `wfi_api`      | API               | Only what migrations grant it, table by table          |
| `wfi_worker`   | Worker            | Only what migrations grant it, table by table          |

See [CONTRIBUTING.md](CONTRIBUTING.md) before changing code and [SECURITY.md](SECURITY.md)
to report a problem.
