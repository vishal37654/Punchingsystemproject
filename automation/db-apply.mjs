/**
 * Applies the database migrations and seed to the Supabase project.
 *
 *   node automation/db-apply.mjs            # apply everything, in one transaction
 *   node automation/db-apply.mjs --check    # connect and report state, change nothing
 *   node automation/db-apply.mjs --grant-admin <auth-user-uuid> "Display Name"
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

const MIGRATIONS = [
  'supabase/migrations/0001_core_schema.sql',
  'supabase/migrations/0002_ingestion.sql',
  'supabase/migrations/0003_punch_data.sql',
  'supabase/migrations/0004_rls.sql',
  'supabase/migrations/0005_dashboard_rpc.sql',
  'supabase/seed.sql',
]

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

  const users = await db.query('select count(*)::int as n from auth.users')
  console.log(`auth users: ${users.rows[0].n}`)
}

async function grantAdmin(db, userId, displayName) {
  if (!userId) {
    // No UUID given: fall back to the only auth user, if there is exactly one.
    const all = await db.query('select id, email from auth.users order by created_at')
    if (all.rowCount !== 1) {
      throw new Error(
        `--grant-admin needs an auth user UUID; the project has ${all.rowCount} users:\n` +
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
       select $1, id from roles where code = 'SUPER_ADMIN'
       on conflict do nothing`,
      [userId],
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
  console.log(`\nGranted. ${check.rowCount} permissions now held by ${displayName}.`)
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
  const as = async (role, claims, label, sql) => {
    await db.query('begin')
    try {
      await db.query(`set local role ${role}`)
      if (claims) await db.query(`select set_config('request.jwt.claims', $1, true)`, [claims])
      const r = await db.query(sql)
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

  await as('authenticated', claims, 'admin reads own profile', 'select * from public.profiles')
  await as('authenticated', claims, 'admin reads permissions', 'select * from public.permissions')
  await as('authenticated', claims, 'admin calls get_my_permissions', 'select * from public.get_my_permissions()')
  await as('authenticated', claims, 'admin calls get_dashboard_summary',
    `select * from public.get_dashboard_summary('2026-12-01', '2026-12-31', null)`)
  await as('authenticated', claims, 'admin inserts contract_punch_raw',
    `insert into public.contract_punch_raw (employee_code) values ('RLS-PROBE') returning id`)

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
  const expectAllowed = results.filter((r) => r.label.startsWith('admin'))
  const blocked = expectAllowed.filter((r) => r.outcome === 'denied')

  console.log('')
  if (leaks.length > 0) console.log(`  !! ${leaks.length} leak(s): ${leaks.map((l) => l.label).join(', ')}`)
  if (blocked.length > 0) console.log(`  !! admin blocked on: ${blocked.map((b) => b.label).join(', ')}`)
  if (leaks.length === 0 && blocked.length === 0) console.log('  RLS behaves: anon and strangers see nothing, admin sees everything.')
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

    const grantIndex = args.indexOf('--grant-admin')
    if (grantIndex !== -1) {
      const next = args[grantIndex + 1]
      const userId = next && !next.startsWith('--') && next.includes('-') ? next : null
      const displayName = args[grantIndex + (userId ? 2 : 1)] ?? 'Administrator'
      await grantAdmin(db, userId, displayName)
      return
    }

    console.log('\nApplying migrations in one transaction.')
    await db.query('begin')

    let applied = 0
    try {
      for (const file of MIGRATIONS) {
        const sql = fs.readFileSync(path.join(ROOT, file), 'utf8')
        try {
          await db.query(sql)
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
