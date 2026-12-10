# Canteen Punching Management System

Reads the daily canteen punching email, imports its Excel attachment, and
presents the punch data as analytics in a responsive web app that installs as a
PWA on Android and iOS.

The authoritative specification is [`docs/PRD.md`](docs/PRD.md). It fixes the
stack, the database schema, the permission codes and the acceptance tests. Read
it before changing anything structural. Working notes for AI assistants are in
[`CLAUDE.md`](CLAUDE.md).

## Status

**Milestone 1 (Foundation), partially complete.** What exists:

- React + TypeScript + Vite PWA with Tailwind, routing, TanStack Query and
  permission-driven navigation.
- Supabase email/password auth, with a disabled-account path and route guards.
- Postgres migrations for the full v1 schema: identity, access control, master
  data, ingestion bookkeeping, raw punch tables per worksheet, the normalized
  `punch_events` layer, duplicate review and audit log.
- Row Level Security on every table, deny by default, permissions checked by
  code through `app.has_permission()`.
- Role and permission seed data.
- The Overview dashboard, reading `get_dashboard_summary`.
- Tested workbook normalization logic (dates, times, identifiers, duplicate
  headers, blank rows, record hashing).
- Tested worksheet parsing and schema validation for both sheets: header-row
  detection, required-header checks that name the missing column, row-level
  rejection with the Excel row number, and blank-row counting that makes a
  batch reconcile.
- Tested payload building: raw-table rows, per-row hashing, the email and file
  identity that makes a repeat run a no-op, insert chunking, and a guard that
  refuses to build a batch whose counts do not add up.
- Four synthetic workbook fixtures, reproducible from a script.

Not built yet: the Gmail and Drive layer, the batched write to Supabase, and
everything behind Milestones 4–6. Each unbuilt page is already
routed behind its own permission guard and names the milestone it belongs to.

The migrations have **not** been executed against a Postgres instance yet — no
local Docker, `psql` or Supabase CLI was available when they were written. Run
them against a scratch Supabase project before trusting them.

## Layout

```
apps/web/              React PWA (Vite)
automation/apps-script/ Daily Gmail ingestion (Apps Script; .js pushed as .gs)
automation/tests/      Node test-runner tests for the pure ingestion logic
supabase/migrations/   Ordered SQL migrations
supabase/seed.sql      Roles and permissions
test-fixtures/         Synthetic workbooks + generator
docs/PRD.md            Specification
```

## Setup

```bash
npm --prefix apps/web install
cp .env.example apps/web/.env     # then fill in the two public Supabase values
npm run dev
```

The app throws on start without `VITE_SUPABASE_URL` and
`VITE_SUPABASE_ANON_KEY`. Those two are public values; database access is
controlled by RLS. The service-role key must never appear in `apps/web`.

### Database

Apply `supabase/migrations/*.sql` in filename order, then `supabase/seed.sql`.
The seed creates no users: make the first administrator by creating the auth
user in the Supabase dashboard, inserting their `profiles` row, and granting the
`SUPER_ADMIN` role.

## Commands

```bash
npm run dev                  # Vite dev server
npm run build                # typecheck + production build into apps/web/dist
npm run lint                 # oxlint
npm test                     # web + automation tests
npm run test:web             # vitest
npm run test:automation      # node --test on the normalization module
npm run fixtures             # regenerate synthetic workbooks
npm run inspect -- "CANTEEN PUNCHING DETAILS.xlsx"   # dry-run a workbook, no database
```

`npm run inspect` puts a real workbook through the same parsing and payload
rules the import uses and prints what would be written: per-sheet counts,
rejections with their Excel row numbers, dimension coverage, punch-hour
distribution and repeat-punch candidates. It reads the file and nothing else —
no database, no login, no network. Personal fields are masked unless you pass
`--unmasked`.

Single tests:

```bash
npm --prefix apps/web run test -- src/app/navigation.test.ts
npm --prefix apps/web run test -- -t "has unique paths"
node --test --test-name-pattern "leading zeros" automation/tests/normalize.test.mjs
```

## Deployment

The frontend is static files. There is no server to host: Supabase is the
backend, and the browser talks to it directly. Any static host works, as long
as it does three things.

1. Build with `npm run build`, serve `apps/web/dist`.
2. Serve `index.html` for any path it does not recognise, or every deep link
   (`/punches`, a refresh on `/imports/upload`) returns 404. `_redirects`
   covers Cloudflare Pages and Netlify; `vercel.json` covers Vercel.
3. Set the two public variables at build time: `VITE_SUPABASE_URL` and
   `VITE_SUPABASE_ANON_KEY`. They are public by design; RLS is the access
   control. **The service-role key never goes in a frontend environment
   variable.**

| Host | Notes |
| --- | --- |
| **Cloudflare Pages** | The spec's choice (PRD §7). Free, custom domain, `_redirects` already in `apps/web/public/`. |
| **Vercel** | Works as is with `vercel.json`. Check their terms before using the free Hobby plan for a company's internal system - it is for non-commercial use. |
| **Netlify** | Same as Cloudflare: `_redirects` is read as written. |
| **GitHub Pages** | Works, with two catches: it has no rewrite rules, so deep links need a `404.html` copy of `index.html`; and Pages from a private repository needs a paid plan. |

Whichever host, the build happens on their machine from a clean checkout -
which has no `apps/web/public/brand/` files, because that folder is gitignored.
The sign-in photograph is fine: it comes from `app_branding` in the database.
The **logo** does not - a clean build falls back to the plain wordmark. Either
commit the artwork (the owner's call) or move it into `app_branding` the same
way the photograph went.

See PRD §14 for the full checklist.

## Data handling

`CANTEEN PUNCHING DETAILS.xlsx` is real employee data. It is gitignored and must
stay that way: no commits, no demos, no use as a test fixture. Use
`test-fixtures/` instead.
