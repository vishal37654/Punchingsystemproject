# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Current state of this repository

Milestone 1 (Foundation) is built and the schema is live. Data gets in
through the browser upload page; the Gmail job is not written. `docs/PRD.md` is the authoritative
specification — 1919 lines, 22 sections, prescriptive about the stack, the table
definitions, the permission codes and the RPC names. Read it before proposing
anything structural; follow it or raise the conflict explicitly.

```
apps/web/              React + TS + Vite PWA: auth, routing, shell, Overview, workbook upload
automation/apps-script/ Normalize.js + Parse.js + Batch.js (tested) + Config.js; Gmail/Drive/HTTP not written
automation/tests/      node --test over the pure normalization logic
automation/db-apply.mjs  applies migrations, probes RLS, smoke-tests an import
supabase/migrations/   0001..0007 — schema, RLS, dashboard RPC, manual upload, normalization
supabase/seed.sql      permissions, roles, role_permissions
test-fixtures/         4 synthetic workbooks + generate.py
docs/PRD.md            the spec
```

`CANTEEN PUNCHING DETAILS.xlsx` is the real source workbook and holds real
employee data. It is gitignored. Never commit it, never use it as a fixture,
never put its rows in a demo or a prompt. Use `test-fixtures/` — `generate.py`
rebuilds those from synthetic people and mirrors every real-file quirk.

The migrations **have been applied** to the live Supabase project and the
access model was probed rather than assumed: `anon` is refused every table
except `app_branding` (one row, the sign-in photograph, readable before anyone
has an identity and writable only with `settings.manage`) and
the dashboard RPC, a user with no profile sees zero punch rows, and an
administrator can run an upload but cannot file a batch under another user or
delete a punch row. `node automation/db-apply.mjs --verify` re-runs those
probes; `--smoke` runs a whole import end to end and rolls it back.

Connection details live in a gitignored `.env` at the repo root
(`SUPABASE_PROJECT_REF`, `SUPABASE_DB_HOST`, `SUPABASE_DB_PORT`,
`SUPABASE_DB_PASSWORD`) — never on the command line. The host is the
**`aws-1`** pooler: `aws-0` returns `tenant/user postgres.<ref> not found`.

## Commands

```bash
npm --prefix apps/web install
cp .env.example apps/web/.env     # fill in the two public Supabase values first
npm run dev                       # Vite dev server
npm run build                     # tsc -b + vite build into apps/web/dist
npm run lint                      # oxlint
npm test                          # web + automation
npm run fixtures                  # regenerate synthetic workbooks
npm run inspect -- "<workbook>"   # dry-run a workbook through the import rules
```

```bash
node automation/db-apply.mjs            # apply pending migrations in one transaction
node automation/db-apply.mjs --check    # tables, RLS coverage, policy and seed counts
node automation/db-apply.mjs --verify   # impersonate anon/admin/stranger, prove RLS
node automation/db-apply.mjs --smoke    # one import end to end, then roll back
node automation/db-apply.mjs --grant-admin "Name"
node automation/db-apply.mjs --set-login-image <file.jpg|none>   # sign-in photo
```

Applied migrations are recorded in `app.schema_migrations`, so the apply is
re-runnable. Add a numbered file to `supabase/migrations/` and re-run.

`npm run inspect` is the fastest way to check a change against real data: it
runs Parse.js and Batch.js over a workbook and prints counts, rejections and
distributions without a database or a login. It masks personal fields by
default — keep it that way when pasting output anywhere.

Single tests:

```bash
npm --prefix apps/web run test -- src/app/navigation.test.ts
npm --prefix apps/web run test -- -t "has unique paths"
node --test --test-name-pattern "leading zeros" automation/tests/normalize.test.mjs
```

The app throws on start without `VITE_SUPABASE_URL` and
`VITE_SUPABASE_ANON_KEY`, by design. Both are public; RLS is the access control.

Three `oxlint` warnings in `AuthProvider.tsx` are known and accepted (fast
refresh prefers one export per file; the effect's `setLoading` is a deliberate
sync with an external system).

Apps Script has no CLI entry point: the daily job is fired by a time-driven
trigger, or manually via `runDailyImport()` in the Apps Script editor.

## Architecture

Three runtimes, no always-on server. The no-server constraint is the reason for every stack choice; see spec §7.1–7.3 before suggesting .NET, Python, Render, Vercel or a background worker.

1. **Google Apps Script** (`automation/apps-script/`) — the scheduled ingestion runtime. Owned by the mailbox owner's Google account, timezone `Asia/Kolkata`. Daily: searches Gmail over a 3–7 day rolling lookback, matches sender **and** subject **and** body markers (all three must pass), pulls the `.xlsx` attachment, parses it, and POSTs batched JSON to Supabase. All config and the ingestion secret live in Script Properties, never in source.
2. **Supabase** (`supabase/`) — PostgreSQL, Auth, Storage, RLS. This is also the backend: business logic goes in SQL views/RPCs, with Edge Functions only for what must not run in a browser.
3. **React + TypeScript + Vite PWA** (`apps/web/`) — static assets on Cloudflare Pages. Talks to Supabase directly via the anon key; carries no privileged credential.

Stack is fixed by spec §7: Tailwind + shadcn/ui, Recharts, TanStack Table, TanStack Query, React Hook Form + Zod, React Router, Vite PWA plugin.

### Getting data in, today

The Gmail path is not built. `/imports/upload` reads an `.xlsx` in the browser
and writes all three layers in one action: `import_batches` → raw tables →
`normalize_import_batch(batch_id)` → `punch_events`.

The import rules are **not** reimplemented for the browser.
`apps/web/src/lib/import-engine.ts` loads `Normalize.js`, `Parse.js` and
`Batch.js` verbatim with Vite's `?raw` and evaluates them in one shared scope —
the environment Apps Script already gives them. One copy of the logic, three
runtimes. Changing a parse rule means changing those files and nothing else.
`workbook-reader.ts` matches `inspect-workbook.mjs` library-for-library and
cell-for-cell, so `npm run inspect` and the upload page agree.

`buildRows` takes a synchronous hash callback and the browser's only SHA-256 is
async; the parser already stores each row's canonical string, so they are
hashed up front and the callback becomes a lookup. Do not substitute a
synchronous non-SHA-256 hash: the digest has to match the Apps Script one.

`buildImportPayload` accepts `context.source === 'MANUAL'`: no email to key on,
`email_import` comes back null and `import_batches.email_import_id` stays null.
Idempotency then rests on `file_sha256`, which stays non-unique — a repeat
upload warns and lists the earlier batches rather than failing.

### Data flows through three layers, never two

`contract_punch_raw` / `executive_punch_raw` (one table per source sheet, all source columns verbatim) → `punch_events` (normalized analytics layer, snapshots + nullable FKs) → SQL RPCs → UI.

The two raw tables are **not** merged and must stay separately addressable. The sheets have different schemas and different coverage, and reports have to be able to say which source a number came from.

### Trust boundaries

- The browser holds only `VITE_SUPABASE_URL` and the anon key. The service-role key must never reach a frontend bundle or a Cloudflare Pages env var.
- Apps Script authenticates to the ingestion endpoint with its own high-entropy secret (optionally HMAC-SHA256 over timestamp + body, rejecting stale/replayed requests) — independent of user sessions.
- Browser writes are gated on `imports.retry` (migration 0006): insert only,
  never update or delete on punch rows; a batch must carry
  `started_by = auth.uid()`; raw rows are accepted only against an unfinished
  batch the same user started. A policy subquery runs under the caller's own
  RLS, so `import_batches_select_own` exists to make those EXISTS checks work —
  the two go together.
- **Permissions are enforced in the database, not the UI.** RLS on every exposed table, deny by default. Menu visibility is cosmetic. Exports must obey the same row-level rules as the screen. Use the permission codes from spec §4.2 (`dashboard.view`, `imports.retry`, `roles.manage`, …) — not hard-coded role string checks.

## Data handling invariants

These are the traps. Each one spans several spec sections and will silently corrupt data if missed.

- **`CONTRACT LIST` has a blank row 1; headers are on row 2.** Detect or configure the header row. Never assume row 1.
- **`CONTRACT LIST` also has a blank column A** — the `Sr.No.` header sits in column B. Verified by reading the workbook; the PRD does not mention it. Index columns by resolved header name, never by a fixed offset.
- **`EXECUTIVES ASSOCIATES APPRENTIC` has its headers on row 1**, unlike the other sheet. Each worksheet gets its own header-row configuration.
- **`Card Number` arrives as a *number*** in the real file while `Employee Code` arrives as text. This is the concrete path by which a leading zero disappears, so stringify on read.
- **`EXECUTIVES ASSOCIATES APPRENTIC` has two columns both literally named `Punch Type`** (source columns J and M). Resolve by column *position* into distinct internal names — `punch_type_code` and `punch_type_description`. Do not let one overwrite the other.
- **Employee codes and card numbers are strings.** Never coerce to numbers; leading zeros are significant. Trim whitespace for matching only, keep the original in the raw row.
- **Idempotency** is keyed on `email_imports(gmail_message_id, attachment_id)` plus `import_batches.file_sha256`. Re-running the same email or attachment must create zero new records. Do not rely on `is:unread`. Never delete or modify the source email.
- **The employee layer is switched off by the owner's decision (2026-12-10).** `unique_employees` counts distinct `(source_sheet, source_employee_identifier)`, not mapped people, so a person holding two identifiers counts twice. The two worksheets share zero identifier values, so nothing double counts across sheets in the current data. The Employee Mapping page, `employees`, `employee_source_identifiers` and `apply_employee_mappings()` all still exist and work — they are hidden and unused, not removed. Restoring the mapped count is one migration. Do not revive this without being asked.
- **Never auto-merge employees by name**, if the employee layer is ever turned back on. Map via `employee_source_identifiers`; conflicts and ambiguities get flagged for human review. `punch_events.source_identifier_type` records which column supplied the identifier, so a mapping never has to guess the type; its CASE mirrors the coalesce in `normalize_import_batch` and the two must change together.
- **Duplicates are flagged, never auto-deleted in v1.** Decisions are recorded with reviewer, reason and timestamp.
- **The EXECUTIVES sheet has no `Contractor` and no `Door` column.** Contractor and canteen analytics apply to `CONTRACT LIST` only. Don't synthesize the missing dimension.
- **`Door` is not a canteen** until an approved Door→`canteen_locations` mapping exists.
- **`Start Time` in the EXECUTIVES sheet is not confirmed to be a punch time.** Same for `Punch Type`, `Clock No` and `Punched@PA`. Do not build first/last-punch or duration logic on unconfirmed semantics — `punch_events.event_semantics_status` exists to carry that uncertainty.
- **A row count is not a meal count**, and a punch count is not a unique-meal count. Keep raw-row metrics and unique-person metrics visually distinct.
- Reject or quarantine invalid required values with a row-level error in `processing_errors`. Never invent a value to make a row pass.
- Reconciliation must hold: source rows = accepted + rejected + blank (reported separately).
- If Google Drive's XLSX→Sheets conversion alters any punch timestamp, abandon conversion and use a tested JS XLSX parser instead. Never accept a conversion that changes data.

## Blocked work

Spec §19 lists 15 open business questions — the exact sender address, subject rule, body markers, run time, authoritative identifier per sheet, duplicate tolerance, `Start Time` meaning, retention period, and whether this is a demo, a pilot or an operational system.

**Never invent values for these.** Treat them as deployment configuration and leave them unset. Foundation work (schema, auth, RLS, parser, UI shell) is not blocked by them; final matching rules, duplicate classification and first/last-punch analysis are.

## Operational constraints worth knowing before you design

- Apps Script: ~6 min per execution, 90 min/day trigger runtime on consumer accounts. Import must batch its inserts, checkpoint, and resume — one HTTP call per row will not finish.
- Supabase Free: 500 MB DB, no automatic backups, and a project can be paused after a week of low activity. Manual export procedure is a deliverable, not an optional extra.
- Cloudflare Workers Free (10 ms CPU) is deliberately **not** the Excel processor. Keep workbook parsing in Apps Script.
- Timezone is `Asia/Kolkata` everywhere — display and scheduling. A time-driven trigger fires within a window, so call the schedule approximate in the UI.
- Zero cost is a target, not an SLA. Don't write copy that promises uptime or backups.
