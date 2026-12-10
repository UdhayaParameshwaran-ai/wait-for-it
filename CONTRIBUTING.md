# Contributing

## Every feature is built test first

This applies to all current and future features.

1. Write a test for the next small behaviour. Run it and watch it fail for the right reason.
2. Write the least code that makes it pass.
3. Tidy up with the tests green.
4. Commit.

| What you are changing                | What comes first                                           |
| ------------------------------------ | ---------------------------------------------------------- |
| Crypto package and opener            | A test, including fixed test vectors                       |
| Services and rules                   | A test, one per rule                                       |
| API endpoints                        | A test through `app.inject` against real PostgreSQL        |
| Database constraints and permissions | A test against real PostgreSQL                             |
| Bug fixes                            | A failing test that reproduces the bug                     |
| UI screens                           | One end-to-end test per main flow, written with the screen |
| Scaffolding and configuration        | No unit tests; checked by running it and by CI             |

**A pull request that adds behaviour without a test is not merged.**

Tests use real dependencies where it matters: PostgreSQL runs in Docker through
Testcontainers rather than being mocked. Time comes from an injected clock
(`fixedClock` in `@wfi/server`), never from `Date.now()` inside the code under test.

## Code rules

- Each API module keeps the order routes → service → repository. Routes validate and
  call the service; only repositories touch the database.
- Request schemas are `z.strictObject`, so unknown fields are refused.
- Errors are thrown as `AppError` subclasses with a code from `@wfi/contracts`. The error
  handler turns them into RFC 9457 problem responses; anything else becomes a generic 500.
- Configuration is read only through `loadEnv` with a zod schema. Nothing else reads
  `process.env`.
- Never log request bodies, passwords, tokens, emails or keys. The logger removes the
  common fields, but do not rely on that.
- `packages/*` never import from `apps/*`. `packages/crypto` imports no framework or
  network code. ESLint enforces both.
- No `dangerouslySetInnerHTML` in the web app.
- New job queues are added to `queueNames` in `@wfi/server`; migrations create them.

## Before you open a pull request

```sh
pnpm format && pnpm lint && pnpm typecheck && pnpm test && pnpm build
```

Keep pull requests small and about one thing. Describe what changed and how you tested it.

## Patched dependencies

Avoid patching third-party code. When there is no other way, use `pnpm patch`, explain the
change in a comment inside the patch, and add a test to `packages/crypto/src/patches.test.ts`
(or the package that uses it) that fails if the patch stops being applied, for example after
an upgrade. Current patches:

| Package        | Why                                                                                     |
| -------------- | --------------------------------------------------------------------------------------- |
| `tlock-js@0.9` | Uses Web Crypto randomness inside Web Workers; upstream only checks for `window` there. |
