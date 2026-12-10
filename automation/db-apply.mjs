/**
 * Applies the database migrations and seed to the Supabase project.
 *
 *   node automation/db-apply.mjs            # apply everything, in one transaction
 *   node automation/db-apply.mjs --check    # connect and report state, change nothing
 *   node automation/db-apply.mjs --grant-admin <auth-user-uuid> "Display Name"
 *   node automation/db-apply.mjs --grant MANAGER <uuid|email> "Display Name"
 *
 * Connection details come from the gitignored .env at the repository root, never
 * from the command line, so the password does not appear in shell history or in
 * the process list.
 *
 * Everything runs inside a single transaction. A failure rolls the whole thing
 * back, so a half-built schema is never left behind and the fix can simply be
 * re-run.
 */

import fs from 'node:fs'
import path from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'

import pg from 'pg'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

process.loadEnvFile(path.join(ROOT, '.env'))

/** Everything in supabase/migrations, in filename order, then the seed. */
function migrationFiles() {
  const dir = path.join(ROOT, 'supabase/migrations')
  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.sql')).sort()
  return [...files.map((f) => `supabase/migrations/${f}`), 'supabase/seed.sql']
}

/**
 * Applied-migration ledger, so re-running this script is safe once some files
 * are already in. It lives in the private `app` schema, which PostgREST does
 * not expose.
 *
 * The first five migrations and the seed went in before this ledger existed,
 * so creating it records them as applied. Without that, a second run would try
 * to create tables that are already there and roll everything back.
 */
const PRE_LEDGER = [
  'supabase/migrations/0001_core_schema.sql',
  'supabase/migrations/0002_ingestion.sql',
  'supabase/migrations/0003_punch_data.sql',
  'supabase/migrations/0004_rls.sql',
  'supabase/migrations/0005_dashboard_rpc.sql',
  'supabase/seed.sql',
]

async function appliedSet(db) {
  const fresh = await db.query(`
    create schema if not exists app;
    create table if not exists app.schema_migrations (
      filename   text primary key,
      applied_at timestamptz not null default now()
    );
    select count(*)::int as n from app.schema_migrations
  `)
  const count = fresh[fresh.length - 1].rows[0].n

  if (count === 0) {
    const already = await db.query(`select to_regclass('public.profiles') is not null as built`)
    if (already.rows[0].built) {
      await db.query(
        `insert into app.schema_migrations (filename) select unnest($1::text[]) on conflict do nothing`,
        [PRE_LEDGER],
      )
      console.log(`ledger created; recorded ${PRE_LEDGER.length} files already applied`)
    }
  }

  const rows = await db.query('select filename from app.schema_migrations')
  return new Set(rows.rows.map((r) => r.filename))
}

function requireEnv(name) {
  const value = process.env[name]
  if (!value || value.trim() === '') {
    throw new Error(`Missing ${name} in .env at the repository root`)
  }
  return value.trim()
}

function client() {
  const ref = requireEnv('SUPABASE_PROJECT_REF')
  return new pg.Client({
    host: requireEnv('SUPABASE_DB_HOST'),
    port: Number(process.env.SUPABASE_DB_PORT ?? 5432),
    // The pooler expects the project ref in the username.
    user: `postgres.${ref}`,
    password: requireEnv('SUPABASE_DB_PASSWORD'),
    database: 'postgres',
    ssl: { rejectUnauthorized: false },
    connectionTimeoutMillis: 20000,
    statement_timeout: 120000,
  })
}

/** Points at the exact line of a syntax error instead of a character offset. */
function describeError(error, sql, file) {
  const lines = [`\nFAILED in ${file}`, `  ${error.severity ?? 'ERROR'}: ${error.message}`]
  if (error.code) lines.push(`  SQLSTATE: ${error.code}`)
  if (error.detail) lines.push(`  detail: ${error.detail}`)
  if (error.hint) lines.push(`  hint: ${error.hint}`)

  if (error.position) {
    const offset = Number(error.position) - 1
    const before = sql.slice(0, offset)
    const line = before.split('\n').length
    const column = offset - before.lastIndexOf('\n')
    lines.push(`  at line ${line}, column ${column}:`)
    const all = sql.split('\n')
    for (let i = Math.max(0, line - 3); i < Math.min(all.length, line + 2); i++) {
      lines.push(`    ${String(i + 1).padStart(4)} ${i === line - 1 ? '>' : ' '} ${all[i]}`)
    }
  }
  return lines.join('\n')
}

async function report(db) {
  const tables = await db.query(`
    select table_name
    from information_schema.tables
    where table_schema = 'public' and table_type = 'BASE TABLE'
    order by table_name
  `)

  console.log(`\npublic tables: ${tables.rowCount}`)
  if (tables.rowCount > 0) {
    console.log('  ' + tables.rows.map((r) => r.table_name).join(', '))

    const rls = await db.query(`
      select c.relname as table_name, c.relrowsecurity as rls_enabled,
             (select count(*) from pg_policies p
               where p.schemaname = 'public' and p.tablename = c.relname) as policies
      from pg_class c
      join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relkind = 'r'
      order by c.relname
    `)
    const unprotected = rls.rows.filter((r) => !r.rls_enabled)
    console.log(`  RLS enabled on ${rls.rowCount - unprotected.length}/${rls.rowCount}`)
    if (unprotected.length > 0) {
      console.log('  !! RLS MISSING on:', unprotected.map((r) => r.table_name).join(', '))
    }
    console.log(`  policies: ${rls.rows.reduce((sum, r) => sum + Number(r.policies), 0)}`)
  }

  const functions = await db.query(`
    select p.proname, n.nspname
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname in ('public', 'app')
      and p.proname in ('has_permission', 'get_my_permissions', 'get_dashboard_summary', 'touch_updated_at')
    order by n.nspname, p.proname
  `)
  console.log(`functions: ${functions.rows.map((r) => `${r.nspname}.${r.proname}`).join(', ') || 'none'}`)

  const hasRoles = tables.rows.some((r) => r.table_name === 'roles')
  if (hasRoles) {
    const counts = await db.query(`
      select
        (select count(*) from roles) as roles,
        (select count(*) from permissions) as permissions,
        (select count(*) from role_permissions) as role_permissions,
        (select count(*) from profiles) as profiles
    `)
    const c = counts.rows[0]
    console.log(`seed: ${c.roles} roles, ${c.permissions} permissions, ${c.role_permissions} grants, ${c.profiles} profiles`)
  }

  const hasBatches = tables.rows.some((r) => r.table_name === 'import_batches')
  if (hasBatches) {
    const d = await db.query(`
      select
        (select count(*) from import_batches) as batches,
        (select count(*) from contract_punch_raw) as contract_raw,
        (select count(*) from executive_punch_raw) as executive_raw,
        (select count(*) from punch_events) as events,
        (select count(*) from processing_errors) as errors
    `)
    const c = d.rows[0]
    console.log(`data: ${c.batches} batches, raw ${c.contract_raw} CONTRACT + ${c.executive_raw} EXECUTIVE, ` +
      `${c.events} punch events, ${c.errors} rejections`)

    if (Number(c.events) > 0) {
      const m = await db.query(`
        select
          (select count(*) from punch_events where source_identifier_type is null) as untyped,
          (select count(*) from punch_events where employee_id is null) as unmapped_rows,
          (select count(*) from unmapped_source_identifiers) as unmapped_people,
          (select count(*) from employees) as employees,
          (select count(*) from employee_source_identifiers where mapping_status = 'MAPPED') as mappings
      `)
      const x = m.rows[0]
      console.log(`mapping: ${x.unmapped_people} distinct identifiers unmapped across ${x.unmapped_rows} rows, ` +
        `${x.employees} employees, ${x.mappings} mappings` +
        (Number(x.untyped) > 0 ? `  !! ${x.untyped} rows missing source_identifier_type` : ''))

      const byType = await db.query(`
        select source_sheet, source_identifier_type, count(*)::int as n
        from unmapped_source_identifiers group by 1, 2 order by 1, 2
      `)
      for (const t of byType.rows) {
        console.log(`  ${t.source_sheet.padEnd(9)} ${String(t.source_identifier_type).padEnd(18)} ${t.n}`)
      }

      // The same identifier value in both sheets may or may not be the same
      // person: that is PRD 19's authoritative-identifier question. Counting
      // the overlap says how often it actually comes up.
      const overlap = await db.query(`
        select count(*)::int as n from (
          select identifier_value from unmapped_source_identifiers where source_sheet = 'CONTRACT'
          intersect
          select identifier_value from unmapped_source_identifiers where source_sheet = 'EXECUTIVE'
        ) both_sheets
      `)
      console.log(`  identifiers in BOTH sheets: ${overlap.rows[0].n}`)
    }

    const recent = await db.query(`
      select source_filename, status, created_at,
             contract_rows_accepted, executive_rows_accepted, rows_rejected
      from import_batches order by created_at desc limit 5
    `)
    for (const b of recent.rows) {
      console.log(`  ${b.created_at.toISOString()}  ${String(b.status).padEnd(10)} ` +
        `${b.source_filename ?? '-'}  accepted ${b.contract_rows_accepted}+${b.executive_rows_accepted}, ` +
        `rejected ${b.rows_rejected}`)
    }
  }

  const users = await db.query(`
    select email, created_at, email_confirmed_at, banned_until, deleted_at,
           last_sign_in_at, encrypted_password is not null and encrypted_password <> '' as has_password
    from auth.users order by created_at
  `)
  console.log(`auth users: ${users.rowCount}`)
  for (const u of users.rows) {
    console.log(`  ${u.email}`)
    console.log(`    password set:  ${u.has_password}`)
    console.log(`    confirmed:     ${u.email_confirmed_at ? u.email_confirmed_at.toISOString() : 'NO - sign-in will be refused'}`)
    console.log(`    last sign-in:  ${u.last_sign_in_at ? u.last_sign_in_at.toISOString() : 'never'}`)
    if (u.banned_until) console.log(`    banned until:  ${u.banned_until.toISOString()}`)
    if (u.deleted_at) console.log(`    deleted at:    ${u.deleted_at.toISOString()}`)
  }
}

/**
 * Gives an existing auth user a profile and a role.
 *
 * Without a profile row the app shows "Account disabled" - which is correct:
 * signing up is not the same as being allowed in, and nothing here creates the
 * account itself. The role decides what they can do, and RLS enforces it; this
 * only records the decision.
 *
 * The user is named by UUID or by email address. Email is what an owner knows.
 */
/**
 * Put the sign-in photograph in the database, where a deploy can reach it.
 *
 * The file is read, checked and stored as a data URL in app_branding. The size
 * ceiling is here because every visit to the sign-in screen downloads this
 * row: a 3 MB photograph would be paid for on every login, forever.
 */
const BRANDING_MAX_BYTES = 400 * 1024
const BRANDING_TYPES = { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp' }

async function setLoginImage(db, file) {
  if (file === 'none') {
    await db.query('update public.app_branding set login_image = null, updated_at = now() where id')
    console.log('\nSign-in photograph cleared; the panel falls back to the gradient.')
    return
  }

  const type = BRANDING_TYPES[path.extname(file).toLowerCase()]
  if (!type) throw new Error(`Not an image this accepts: ${file} (jpg, png or webp)`)

  const bytes = fs.readFileSync(file)
  if (bytes.length > BRANDING_MAX_BYTES) {
    throw new Error(
      `${(bytes.length / 1024).toFixed(0)} KB is over the ${BRANDING_MAX_BYTES / 1024} KB ceiling. ` +
        'Resize or re-compress it: this is downloaded on every visit to the sign-in screen.',
    )
  }

  const dataUrl = `data:${type};base64,${bytes.toString('base64')}`
  const result = await db.query(
    'update public.app_branding set login_image = $1, updated_at = now() where id returning octet_length(login_image) as stored',
    [dataUrl],
  )
  if (result.rowCount === 0) throw new Error('app_branding has no row; apply migration 0017 first.')
  console.log(
    `\nStored ${(bytes.length / 1024).toFixed(0)} KB as ${type}` +
      ` (${(result.rows[0].stored / 1024).toFixed(0)} KB as a data URL).`,
  )
  console.log('The sign-in screen reads it with the anon key; no file needs to ship with the build.')
}

async function grantRole(db, userId, displayName, roleCode = 'SUPER_ADMIN') {
  const valid = await db.query('select code from roles where code = $1', [roleCode])
  if (valid.rowCount === 0) {
    const all = await db.query('select code from roles order by code')
    throw new Error(`Unknown role ${roleCode}. Roles: ${all.rows.map((r) => r.code).join(', ')}`)
  }

  if (userId && userId.includes('@')) {
    const byEmail = await db.query('select id from auth.users where lower(email) = lower($1)', [userId])
    if (byEmail.rowCount === 0) {
      throw new Error(`No auth user with email ${userId}. They must sign up first.`)
    }
    userId = byEmail.rows[0].id
  }

  if (!userId) {
    // No UUID given: fall back to the only auth user, if there is exactly one.
    const all = await db.query('select id, email from auth.users order by created_at')
    if (all.rowCount !== 1) {
      throw new Error(
        `--grant needs an auth user UUID or email; the project has ${all.rowCount} users:\n` +
          all.rows.map((r) => `  ${r.id}  ${r.email}`).join('\n'),
      )
    }
    userId = all.rows[0].id
    console.log(`only auth user: ${all.rows[0].email}`)
  }

  const exists = await db.query('select email from auth.users where id = $1', [userId])
  if (exists.rowCount === 0) {
    throw new Error(`No auth user with id ${userId}. Create it in Supabase → Authentication → Users first.`)
  }

  await db.query('begin')
  try {
    await db.query(
      `insert into profiles (id, display_name, is_active) values ($1, $2, true)
       on conflict (id) do update set display_name = excluded.display_name, is_active = true`,
      [userId, displayName],
    )
    await db.query(
      `insert into user_roles (user_id, role_id)
       select $1, id from roles where code = $2
       on conflict do nothing`,
      [userId, roleCode],
    )
    await db.query('commit')
  } catch (error) {
    await db.query('rollback')
    throw error
  }

  const check = await db.query(
    `select p.code from profiles pr
       join user_roles ur on ur.user_id = pr.id
       join role_permissions rp on rp.role_id = ur.role_id
       join permissions p on p.id = rp.permission_id
      where pr.id = $1 order by p.code`,
    [userId],
  )
  console.log(`\nGranted ${roleCode}. ${check.rowCount} permissions now held by ${displayName}:`)
  console.log('  ' + check.rows.map((r) => r.code).join(', '))
}

/**
 * Impersonates the PostgREST roles to prove RLS is really the access control,
 * rather than trusting that the policies look right.
 */
async function verify(db) {
  const user = await db.query('select id, email from auth.users order by created_at limit 1')
  if (user.rowCount === 0) throw new Error('No auth user to verify against.')
  const uid = user.rows[0].id

  const results = []
  // `sql` may be several statements. They run one at a time, because a
  // data-modifying CTE cannot see its own rows from a subquery in the same
  // statement, and the raw-row policies read back the batch. Reported on the
  // last statement, so setup for a probe goes first.
  const as = async (role, claims, label, sql) => {
    const statements = Array.isArray(sql) ? sql : [sql]
    await db.query('begin')
    try {
      await db.query(`set local role ${role}`)
      if (claims) await db.query(`select set_config('request.jwt.claims', $1, true)`, [claims])
      let r
      for (const statement of statements) r = await db.query(statement)
      results.push({ label, outcome: 'allowed', rows: r.rowCount })
    } catch (error) {
      results.push({ label, outcome: 'denied', detail: `${error.code} ${error.message}` })
    } finally {
      await db.query('rollback')
    }
  }

  const claims = JSON.stringify({ sub: uid, role: 'authenticated' })

  await as('anon', null, 'anon reads profiles', 'select * from public.profiles')
  await as('anon', null, 'anon reads punch_events', 'select * from public.punch_events')
  await as('anon', null, 'anon reads permissions', 'select * from public.permissions')
  await as('anon', null, 'anon calls get_dashboard_summary',
    `select * from public.get_dashboard_summary('2026-12-01', '2026-12-31', null)`)
  // The one table anon is meant to read, and the proof it still cannot write
  // it. The label deliberately does not start with "anon": the summary below
  // treats every anon row that returns data as a leak, and this one is not.
  await as('anon', null, 'branding is public by design', 'select login_image from public.app_branding')
  await as('anon', null, 'anon writes branding',
    `update public.app_branding set login_image = 'data:image/png;base64,x' where id`)

  await as('authenticated', claims, 'admin reads own profile', 'select * from public.profiles')
  await as('authenticated', claims, 'admin reads permissions', 'select * from public.permissions')
  await as('authenticated', claims, 'admin calls get_my_permissions', 'select * from public.get_my_permissions()')
  await as('authenticated', claims, 'admin calls get_dashboard_summary',
    `select * from public.get_dashboard_summary('2026-12-01', '2026-12-31', null)`)
  // Manual upload, end to end: batch, then a raw row against it. Both must
  // pass as the admin and fail for anyone without imports.retry.
  const openBatch = `
    insert into public.import_batches (schema_version, status, started_by, source_filename)
    values ('probe', 'IMPORTING', '${uid}', 'rls-probe.xlsx')`
  const addRawRow = `
    insert into public.contract_punch_raw
      (import_batch_id, source_row_number, employee_code, swipe_date, source_record_hash)
    select id, 1, 'RLS-PROBE', date '2026-12-10', repeat('0', 64) from public.import_batches
    where source_filename = 'rls-probe.xlsx' and started_by = '${uid}'`

  await as('authenticated', claims, 'admin runs a manual upload', [openBatch, addRawRow])
  await as('authenticated', claims, 'admin completes own batch', [
    openBatch,
    `update public.import_batches set status = 'COMPLETED', completed_at = now()
     where source_filename = 'rls-probe.xlsx' and started_by = '${uid}'`,
  ])
  // The avatar bucket: a user writes only the folder named after their own id.
  await as('authenticated', claims, 'user uploads own avatar',
    `insert into storage.objects (bucket_id, name) values ('avatars', '${uid}/avatar.png')`)
  await as('authenticated', claims, "user uploads into someone else's folder",
    `insert into storage.objects (bucket_id, name)
     values ('avatars', '00000000-0000-0000-0000-000000000000/avatar.png')`)
  await as('authenticated', claims, 'user sets own avatar url',
    `select public.set_my_avatar(
       'https://ref.supabase.co/storage/v1/object/public/avatars/${uid}/avatar.png')`)
  await as('authenticated', claims, 'user points avatar at another server',
    `select public.set_my_avatar('https://example.test/evil.png')`)

  await as('authenticated', claims, 'admin files a batch as someone else',
    `insert into public.import_batches (schema_version, started_by)
     values ('probe', '00000000-0000-0000-0000-000000000000') returning id`)
  // The row has to exist for a delete probe to mean anything: with RLS on and
  // no delete policy, a delete over an empty table reports success for zero
  // rows, which looks identical to being allowed.
  await as('authenticated', claims, 'admin deletes a punch row', [
    openBatch,
    addRawRow,
    `delete from public.contract_punch_raw where employee_code = 'RLS-PROBE'`,
  ])

  const unknown = JSON.stringify({ sub: '00000000-0000-0000-0000-000000000000', role: 'authenticated' })
  await as('authenticated', unknown, 'stranger reads punch_events', 'select * from public.punch_events')
  await as('authenticated', unknown, 'stranger calls get_dashboard_summary',
    `select * from public.get_dashboard_summary('2026-12-01', '2026-12-31', null)`)

  console.log('')
  for (const r of results) {
    const detail = r.outcome === 'allowed' ? `${r.rows} row(s)` : r.detail
    console.log(`  ${r.outcome === 'denied' ? 'DENIED ' : 'allowed'}  ${r.label.padEnd(34)} ${detail}`)
  }

  const expectDenied = results.filter((r) => r.label.startsWith('anon') || r.label.startsWith('stranger'))
  const leaks = expectDenied.filter((r) => r.outcome === 'allowed' && r.rows > 0)
  // Two admin probes are meant to fail: RLS is not supposed to let even an
  // administrator misattribute a batch or delete punch rows from the browser.
  const MUST_DENY = ['admin files a batch as someone else', 'admin deletes a punch row']
  const expectAllowed = results.filter((r) => r.label.startsWith('admin') && !MUST_DENY.includes(r.label))
  const blocked = expectAllowed.filter((r) => r.outcome === 'denied')
  // A delete that matches zero rows is RLS working, not permission granted.
  const overreach = results.filter(
    (r) => MUST_DENY.includes(r.label) && r.outcome === 'allowed' && r.rows > 0,
  )
  if (overreach.length > 0) console.log(`  !! not refused: ${overreach.map((o) => o.label).join(', ')}`)

  console.log('')
  if (leaks.length > 0) console.log(`  !! ${leaks.length} leak(s): ${leaks.map((l) => l.label).join(', ')}`)
  if (blocked.length > 0) console.log(`  !! admin blocked on: ${blocked.map((b) => b.label).join(', ')}`)
  if (leaks.length === 0 && blocked.length === 0 && overreach.length === 0) console.log('  RLS behaves: anon and strangers see nothing, admin sees everything.')
}

/**
 * One upload, end to end, as the administrator would run it: open a batch,
 * write raw rows, normalize, read the dashboard. Rolled back at the end, so it
 * can be run against a live project without leaving anything behind.
 */
async function smoke(db) {
  const user = await db.query('select id from auth.users order by created_at limit 1')
  const uid = user.rows[0].id

  await db.query('begin')
  try {
    await db.query('set local role authenticated')
    await db.query(`select set_config('request.jwt.claims', $1, true)`,
      [JSON.stringify({ sub: uid, role: 'authenticated' })])

    const batch = await db.query(
      `insert into public.import_batches
         (schema_version, status, started_by, source_filename, file_sha256,
          contract_rows_total, contract_rows_accepted, executive_rows_total, executive_rows_accepted)
       values ('smoke', 'IMPORTING', $1, 'smoke.xlsx', repeat('b', 64), 2, 2, 1, 1)
       returning id`, [uid])
    const batchId = batch.rows[0].id
    console.log(`\n  batch opened      ${batchId}`)

    await db.query(
      `insert into public.contract_punch_raw
         (import_batch_id, source_row_number, card_number, employee_code, employee_name,
          department, contractor, swipe_date, swipe_time, door, source_record_hash)
       values
         ($1, 1, '045678', '0012', 'SMOKE ONE', 'MOULDING EL', 'BISMILLA ENTERPRISES_EF',
          date '2026-12-08', time '09:05', 'ALFD ENR CANTEEN 1', repeat('1', 64)),
         ($1, 2, '045679', '0013', 'SMOKE TWO', 'ASSEMBLY', 'BISMILLA ENTERPRISES_EF',
          date '2026-12-08', time '12:40', 'ALFD ENR EL CANTEEN 2', repeat('2', 64))`, [batchId])

    await db.query(
      `insert into public.executive_punch_raw
         (import_batch_id, source_row_number, punch_date, employee_no, employee_name,
          dept_code, start_time, punch_type_description, source_record_hash)
       values ($1, 1, date '2026-12-08', 'E-0001', 'SMOKE THREE', 'D01', time '12:15',
               'System Upload (Through Clock)', repeat('3', 64))`, [batchId])
    console.log('  raw rows written  3')

    const normalized = await db.query('select * from public.normalize_import_batch($1)', [batchId])
    const n = normalized.rows[0]
    console.log(`  normalized        CONTRACT ${n.contract_events}, EXECUTIVE ${n.executive_events}, unmapped ${n.unmapped}`)

    // Re-running must add nothing: the (source_sheet, source_record_id) unique
    // constraint is what makes a retry safe.
    const again = await db.query('select * from public.normalize_import_batch($1)', [batchId])
    console.log(`  re-run added      CONTRACT ${again.rows[0].contract_events}, EXECUTIVE ${again.rows[0].executive_events}`)

    const events = await db.query(
      // punch_date::text, because the driver turns a date into a local-midnight
      // Date and printing it as UTC would show the previous day.
      `select source_sheet, source_employee_identifier, punch_date::text as punch_date, punch_time,
              event_timestamp, department_snapshot, contractor_snapshot, location_snapshot,
              canteen_location_id, employee_id, event_semantics_status, duplicate_status
       from public.punch_events where import_batch_id = $1 order by source_sheet, punch_time`, [batchId])
    console.log('')
    for (const e of events.rows) {
      console.log(`  ${e.source_sheet.padEnd(9)} id=${e.source_employee_identifier.padEnd(7)} ` +
        `${e.punch_date} ${String(e.punch_time)} ` +
        `ts=${e.event_timestamp ? e.event_timestamp.toISOString() : 'null'} ` +
        `dept=${e.department_snapshot ?? '-'} contractor=${e.contractor_snapshot ?? '-'} ` +
        `door=${e.location_snapshot ?? '-'} canteen=${e.canteen_location_id ?? 'unapproved'} ` +
        `employee=${e.employee_id ?? 'unmapped'} ${e.event_semantics_status}/${e.duplicate_status}`)
    }

    await db.query(
      `update public.import_batches set status = 'COMPLETED', completed_at = now() where id = $1`,
      [batchId])

    // Mapping, as the Employee Mapping page performs it.
    const worklist = await db.query(
      `select source_sheet, source_identifier_type, identifier_value, punch_count, names
       from public.unmapped_source_identifiers order by identifier_value`)
    console.log(`\n  worklist          ${worklist.rowCount} unmapped identifiers`)

    const target = worklist.rows[0]
    const employee = await db.query(
      `insert into public.employees (canonical_employee_code, display_name)
       values ($1, $2) returning id`,
      [target.identifier_value, target.names?.[0] ?? null])

    await db.query(
      `insert into public.employee_source_identifiers
         (employee_id, source_sheet, identifier_type, identifier_value,
          mapping_status, reviewed_by, reviewed_at)
       values ($1, $2, $3, $4, 'MAPPED', $5, now())`,
      [employee.rows[0].id, target.source_sheet, target.source_identifier_type,
       target.identifier_value, uid])

    const applied = await db.query('select public.apply_employee_mappings() as n')
    console.log(`  mapped ${target.identifier_value}: ${applied.rows[0].n} punch rows attached`)

    const again2 = await db.query('select public.apply_employee_mappings() as n')
    console.log(`  re-applied        ${again2.rows[0].n} rows (already attached ones are left alone)`)

    const left = await db.query('select count(*)::int as n from public.unmapped_source_identifiers')
    console.log(`  worklist now      ${left.rows[0].n} unmapped identifiers`)

    const summary = await db.query(
      `select * from public.get_dashboard_summary('2026-12-01', '2026-12-31', null)`)
    console.log('\n  dashboard:', JSON.stringify(summary.rows[0]))

    const contractOnly = await db.query(
      `select total_punch_rows from public.get_dashboard_summary('2026-12-01', '2026-12-31', 'CONTRACT')`)
    console.log(`  CONTRACT only:    ${contractOnly.rows[0].total_punch_rows} rows`)
  } finally {
    await db.query('rollback')
    console.log('\n  rolled back; nothing was kept.')
  }
}

/**
 * What the punch data actually looks like, read from the imported rows rather
 * than assumed: how many punches a person gets in a day, when they happen, and
 * whether any source column could be carrying an in/out marker.
 */
async function profile(db) {
  // Run as the administrator, not as the database owner: the analytics RPCs
  // check permissions, and reading them as a superuser would prove nothing
  // about what the app can actually see.
  const user = await db.query('select id from auth.users order by created_at limit 1')
  await db.query('begin')
  await db.query('set local role authenticated')
  await db.query(`select set_config('request.jwt.claims', $1, true)`,
    [JSON.stringify({ sub: user.rows[0].id, role: 'authenticated' })])

  const show = async (title, sql) => {
    const r = await db.query(sql)
    console.log(`\n${title}`)
    for (const row of r.rows) console.log('  ' + Object.values(row).map(String).join('  '))
    if (r.rowCount === 0) console.log('  (none)')
  }

  await show('roles (get_punch_roles)', `
    select * from get_punch_roles('2026-11-01', '2026-12-31')`)

  await show('top members of the EXECUTIVE role', `
    select identifier, employee_name, departments, punches, days, first_punch, last_punch
    from get_role_members('2026-11-01', '2026-12-31', 'EXECUTIVE', null) limit 5`)

  await show('CONTRACT doors for Third Party Contract Labour', `
    select * from get_role_doors('2026-11-01', '2026-12-31', 'CONTRACT', 'Third Party Contract Labour')`)

  await show('punches per employee-day', `
    select source_sheet, punches_in_day, count(*)::int as employee_days
    from (
      select source_sheet, source_employee_identifier, punch_date,
             count(*)::int as punches_in_day
      from punch_events
      group by 1, 2, 3
    ) per_day
    group by 1, 2 order by 1, 2`)

  await show('punches by hour', `
    select source_sheet, to_char(punch_time, 'HH24') as hour, count(*)::int as punches
    from punch_events where punch_time is not null
    group by 1, 2 order by 1, 2`)

  // Any column that encodes IN/OUT would have a small set of repeated values.
  await show('CONTRACT: distinct values per candidate column', `
    select 'category' as column_name, count(distinct category)::int as distinct_values from contract_punch_raw
    union all select 'door', count(distinct door)::int from contract_punch_raw
    union all select 'contractor', count(distinct contractor)::int from contract_punch_raw`)

  await show('EXECUTIVE: distinct values per candidate column', `
    select 'punch_type_code' as column_name,
           count(punch_type_code)::int as non_null,
           count(distinct punch_type_code)::int as distinct_values from executive_punch_raw
    union all select 'punch_type_description', count(punch_type_description)::int,
           count(distinct punch_type_description)::int from executive_punch_raw
    union all select 'process_status', count(process_status)::int,
           count(distinct process_status)::int from executive_punch_raw
    union all select 'version', count(version)::int,
           count(distinct version)::int from executive_punch_raw`)

  // The time window wraps past midnight when the start is later than the end.
  // The data has 02:xx punches, so a non-wrapping comparison would return
  // nothing for exactly the night shift that most needs looking at.
  await show('time window: all day, morning, and a window across midnight', `
    select 'no window      ' as window, coalesce(sum(punches), 0)::int as punches
    from get_punch_roles('2000-01-01', '2100-01-01')
    union all select '06:00-09:00    ', coalesce(sum(punches), 0)::int
    from get_punch_roles('2000-01-01', '2100-01-01', '06:00', '09:00')
    union all select '22:00-04:00 wrap', coalesce(sum(punches), 0)::int
    from get_punch_roles('2000-01-01', '2100-01-01', '22:00', '04:00')`)

  // The wrap must equal its two halves, and must not equal the inverted window.
  await show('time window: wrap reconciles with its halves', `
    with w as (
      select
        (select coalesce(sum(punches), 0)::int from get_punch_roles('2000-01-01', '2100-01-01', '22:00', '04:00')) as wrap,
        (select coalesce(sum(punches), 0)::int from get_punch_roles('2000-01-01', '2100-01-01', '22:00', '23:59:59')) as late,
        (select coalesce(sum(punches), 0)::int from get_punch_roles('2000-01-01', '2100-01-01', '00:00', '04:00')) as early,
        (select coalesce(sum(punches), 0)::int from get_punch_roles('2000-01-01', '2100-01-01', '04:00', '22:00')) as daytime
    )
    select wrap, late, early, daytime,
           case when wrap = late + early then 'OK' else 'MISMATCH' end as halves_add_up
    from w`)

  // A department filter must partition the data: one department's rows plus
  // everything else must come back to the unfiltered total, and a row with no
  // department must never be claimed by a filter.
  await show('department filter partitions the data', `
    with d as (
      select department from get_punch_departments('2000-01-01', '2100-01-01') order by 1 limit 1
    ),
    totals as (
      select
        (select coalesce(sum(punches), 0)::int from get_punch_roles('2000-01-01', '2100-01-01')) as everything,
        (select coalesce(sum(punches), 0)::int
           from get_punch_roles('2000-01-01', '2100-01-01', null, null, (select department from d))) as one_dept,
        (select count(*)::int from punch_events
          where nullif(btrim(department_snapshot), '') is null) as no_department
    )
    select (select department from d) as sampled, everything, one_dept, no_department,
           case when one_dept > 0 and one_dept < everything then 'OK' else 'CHECK' end as partitions
    from totals`)

  await show('CONTRACT category values', `
    select coalesce(category, '(null)') as category, count(*)::int as punches
    from contract_punch_raw group by 1 order by 2 desc`)

  await show('EXECUTIVE dept_code values', `
    select coalesce(dept_code, '(null)') as dept_code, count(*)::int as punches
    from executive_punch_raw group by 1 order by 2 desc limit 15`)

  await show('CONTRACT door values', `
    select door, count(*)::int as punches from contract_punch_raw group by 1 order by 2 desc`)

  await show('EXECUTIVE punch_type_description values', `
    select coalesce(punch_type_description, '(null)') as value, count(*)::int
    from executive_punch_raw group by 1 order by 2 desc limit 10`)

  await db.query('rollback')

  // An in/out pair would show as two punches close together. Meals would be
  // hours apart.
  await show('gap between consecutive punches, same person same day', `
    select source_sheet, bucket, count(*)::int as pairs from (
      select source_sheet,
        case
          when gap <  interval '5 minutes'  then 'a. under 5 min'
          when gap <  interval '30 minutes' then 'b. 5-30 min'
          when gap <  interval '2 hours'    then 'c. 30 min - 2 h'
          else                                   'd. over 2 h'
        end as bucket
      from (
        select source_sheet,
               punch_time - lag(punch_time) over (
                 partition by source_sheet, source_employee_identifier, punch_date
                 order by punch_time) as gap
        from punch_events where punch_time is not null
      ) gaps where gap is not null
    ) bucketed group by 1, 2 order by 1, 2`)
}

async function main() {
  const args = process.argv.slice(2)
  const db = client()

  await db.connect()
  const version = await db.query('select version()')
  console.log('connected:', version.rows[0].version.split(' ').slice(0, 2).join(' '))

  try {
    if (args.includes('--check')) {
      await report(db)
      return
    }

    if (args.includes('--verify')) {
      await verify(db)
      return
    }

    const imageIndex = args.indexOf('--set-login-image')
    if (imageIndex !== -1) {
      const file = args[imageIndex + 1]
      if (!file) throw new Error('Usage: --set-login-image <file.jpg|none>')
      await setLoginImage(db, file)
      return
    }

    if (args.includes('--profile')) {
      await profile(db)
      return
    }

    if (args.includes('--smoke')) {
      await smoke(db)
      return
    }

    // --grant-admin [user] "Name"        - SUPER_ADMIN, kept for existing use
    // --grant ROLE <uuid|email> "Name"   - any seeded role
    const adminIndex = args.indexOf('--grant-admin')
    if (adminIndex !== -1) {
      const next = args[adminIndex + 1]
      const userId = next && !next.startsWith('--') && next.includes('-') ? next : null
      const displayName = args[adminIndex + (userId ? 2 : 1)] ?? 'Administrator'
      await grantRole(db, userId, displayName, 'SUPER_ADMIN')
      return
    }

    const grantIndex = args.indexOf('--grant')
    if (grantIndex !== -1) {
      const roleCode = (args[grantIndex + 1] ?? '').toUpperCase()
      const who = args[grantIndex + 2] ?? null
      const displayName = args[grantIndex + 3] ?? who ?? 'User'
      if (!roleCode || !who) {
        throw new Error('Usage: --grant ROLE <uuid|email> "Display Name"')
      }
      await grantRole(db, who, displayName, roleCode)
      return
    }

    const done = await appliedSet(db)
    const pending = migrationFiles().filter((f) => !done.has(f))

    if (pending.length === 0) {
      console.log('\nNothing to apply; every migration is already recorded.')
      await report(db)
      return
    }

    console.log(`\nApplying ${pending.length} file(s) in one transaction.`)
    await db.query('begin')

    let applied = 0
    try {
      for (const file of pending) {
        const sql = fs.readFileSync(path.join(ROOT, file), 'utf8')
        try {
          await db.query(sql)
          await db.query('insert into app.schema_migrations (filename) values ($1)', [file])
        } catch (error) {
          console.error(describeError(error, sql, file))
          throw error
        }
        console.log(`  ok  ${file}`)
        applied++
      }
      await db.query('commit')
      console.log(`\nCommitted ${applied} files.`)
    } catch (error) {
      await db.query('rollback')
      console.error(`\nRolled back. The database is unchanged; ${applied} file(s) had succeeded before the failure.`)
      throw error
    }

    await report(db)
  } finally {
    await db.end()
  }
}

main().catch((error) => {
  console.error('\n' + (error.message ?? String(error)))
  process.exit(1)
})
