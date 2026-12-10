/**
 * Employee mapping: attaching source identifiers to people.
 *
 * The rule this page exists to enforce is that employees are never merged by
 * name. A punch row becomes a person only through an explicit, recorded
 * decision here, and every decision carries who made it and when.
 *
 * Two actions, and the difference matters:
 *
 *   Create  - this identifier is a person we have no record of. Makes one
 *             employee for one identifier. Never merges anything.
 *   Link    - this identifier is someone already in the system, under another
 *             identifier. This is the only way two identifiers become one
 *             person, and it is always a human choosing.
 *
 * An identifier seen under more than one name is excluded from bulk create and
 * flagged: that is a conflict for a person to settle, not something to resolve
 * by picking the first value.
 */

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'

import { useAuth } from '@/features/auth/AuthProvider'
import { supabase } from '@/lib/supabase'
import { formatCount } from '@/lib/utils'

const PAGE_SIZE = 50

type Unmapped = {
  source_sheet: 'CONTRACT' | 'EXECUTIVE'
  source_identifier_type: string
  identifier_value: string
  punch_count: number
  first_seen: string
  last_seen: string
  names: string[] | null
  departments: string[] | null
  contractors: string[] | null
}

type Employee = { id: string; canonical_employee_code: string; display_name: string | null }

/** The view has no single-column key; this is what a row is identified by. */
const rowKey = (row: Unmapped) =>
  `${row.source_sheet}:${row.source_identifier_type}:${row.identifier_value}`

function LinkToExisting({
  row,
  onLink,
  busy,
}: {
  row: Unmapped
  onLink: (employeeId: string) => void
  busy: boolean
}) {
  const [term, setTerm] = useState('')

  const { data } = useQuery({
    queryKey: ['employee-search', term],
    enabled: term.trim().length >= 2,
    queryFn: async () => {
      const t = term.trim().replace(/[,()]/g, '')
      const { data, error } = await supabase
        .from('employees')
        .select('id, canonical_employee_code, display_name')
        .or(`canonical_employee_code.ilike.%${t}%,display_name.ilike.%${t}%`)
        .limit(10)
      if (error) throw error
      return data as Employee[]
    },
  })

  return (
    <div className="mt-2 rounded-md border border-slate-200 bg-slate-50 p-2">
      <input
        type="search"
        value={term}
        autoFocus
        placeholder="Search existing employees by code or name"
        onChange={(e) => setTerm(e.target.value)}
        className="w-full rounded border border-slate-300 px-2 py-1 text-sm"
      />
      {term.trim().length >= 2 && (data?.length ?? 0) === 0 && (
        <p className="mt-1 text-xs text-slate-500">No employee matches. Use Create instead.</p>
      )}
      <ul className="mt-1 space-y-1">
        {data?.map((employee) => (
          <li key={employee.id}>
            <button
              type="button"
              disabled={busy}
              onClick={() => onLink(employee.id)}
              className="w-full rounded px-2 py-1 text-left text-sm hover:bg-white disabled:opacity-40"
            >
              <span className="font-mono text-xs">{employee.canonical_employee_code}</span>{' '}
              {employee.display_name ?? '—'}
            </button>
          </li>
        ))}
      </ul>
      <p className="mt-1 text-xs text-slate-500">
        Linking says {row.identifier_value} is the same person. It is recorded with your name.
      </p>
    </div>
  )
}

export function EmployeeMappingPage() {
  const { session, permissions } = useAuth()
  const queryClient = useQueryClient()

  const [sheet, setSheet] = useState<string>('all')
  const [page, setPage] = useState(0)
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [linking, setLinking] = useState<string | null>(null)
  const [result, setResult] = useState<string | null>(null)

  const mayMap = permissions.has('mappings.manage')

  const { data, error, isPending } = useQuery({
    queryKey: ['unmapped', sheet, page],
    queryFn: async () => {
      let query = supabase
        .from('unmapped_source_identifiers')
        .select('*', { count: 'exact' })
        .order('punch_count', { ascending: false })
        .order('identifier_value', { ascending: true })
        .range(page * PAGE_SIZE, page * PAGE_SIZE + PAGE_SIZE - 1)
      if (sheet !== 'all') query = query.eq('source_sheet', sheet)

      const { data, count, error } = await query
      if (error) throw error
      return { rows: (data ?? []) as unknown as Unmapped[], count: count ?? 0 }
    },
  })

  const rows = data?.rows ?? []
  const total = data?.count ?? 0

  /** One name seen: safe to create without a person choosing between names. */
  const unambiguous = rows.filter((row) => (row.names?.length ?? 0) === 1)

  async function recordMapping(row: Unmapped, employeeId: string) {
    const { error } = await supabase.from('employee_source_identifiers').insert({
      employee_id: employeeId,
      source_sheet: row.source_sheet,
      identifier_type: row.source_identifier_type,
      identifier_value: row.identifier_value,
      mapping_status: 'MAPPED',
      reviewed_by: session?.user.id,
      reviewed_at: new Date().toISOString(),
    })
    if (error) throw error
  }

  /** Mappings only change rows imported later unless this runs. */
  async function backfill() {
    const { data, error } = await supabase.rpc('apply_employee_mappings')
    if (error) throw error
    return (data as number) ?? 0
  }

  const createEmployees = useMutation({
    mutationFn: async (targets: Unmapped[]) => {
      const { data: created, error } = await supabase
        .from('employees')
        .insert(
          targets.map((row) => ({
            canonical_employee_code: row.identifier_value,
            display_name: row.names?.[0] ?? null,
          })),
        )
        .select('id, canonical_employee_code')
      if (error) throw error

      const byCode = new Map((created as Employee[]).map((e) => [e.canonical_employee_code, e.id]))
      for (const row of targets) {
        const employeeId = byCode.get(row.identifier_value)
        if (!employeeId) throw new Error(`No employee was created for ${row.identifier_value}`)
        await recordMapping(row, employeeId)
      }

      return { created: targets.length, updated: await backfill() }
    },
    onSuccess: ({ created, updated }) => {
      setSelected(new Set())
      setResult(
        `Created ${formatCount(created)} employees and attached ${formatCount(updated)} punch rows.`,
      )
      void queryClient.invalidateQueries({ queryKey: ['unmapped'] })
      void queryClient.invalidateQueries({ queryKey: ['dashboard-summary'] })
      void queryClient.invalidateQueries({ queryKey: ['punch-events'] })
    },
  })

  const linkExisting = useMutation({
    mutationFn: async ({ row, employeeId }: { row: Unmapped; employeeId: string }) => {
      await recordMapping(row, employeeId)
      return backfill()
    },
    onSuccess: (updated) => {
      setLinking(null)
      setResult(`Linked. ${formatCount(updated)} punch rows attached.`)
      void queryClient.invalidateQueries({ queryKey: ['unmapped'] })
      void queryClient.invalidateQueries({ queryKey: ['dashboard-summary'] })
      void queryClient.invalidateQueries({ queryKey: ['punch-events'] })
    },
  })

  const busy = createEmployees.isPending || linkExisting.isPending
  const mutationError = createEmployees.error ?? linkExisting.error

  return (
    <div className="space-y-4">
      <header>
        <h1 className="text-xl font-semibold text-slate-900">Employee Mapping</h1>
        <p className="text-sm text-slate-500">
          Source identifiers with no employee record. Nothing is matched by name; every mapping here
          is a decision recorded against your account.
        </p>
      </header>

      <div className="flex flex-wrap items-end gap-3 rounded-xl border border-slate-200 bg-white p-4">
        <label className="text-sm">
          <span className="block font-medium text-slate-700">Source worksheet</span>
          <select
            value={sheet}
            onChange={(e) => {
              setSheet(e.target.value)
              setPage(0)
              setSelected(new Set())
            }}
            className="mt-1 rounded-md border border-slate-300 px-2 py-1.5"
          >
            <option value="all">Both worksheets</option>
            <option value="CONTRACT">CONTRACT LIST</option>
            <option value="EXECUTIVE">EXECUTIVES ASSOCIATES APPRENTIC</option>
          </select>
        </label>

        <div className="ml-auto flex items-center gap-3">
          <span className="text-sm text-slate-600">{formatCount(selected.size)} selected</span>
          <button
            type="button"
            disabled={!mayMap || busy || selected.size === 0}
            onClick={() =>
              createEmployees.mutate(rows.filter((row) => selected.has(rowKey(row))))
            }
            className="rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white disabled:opacity-40"
          >
            {createEmployees.isPending ? 'Creating…' : 'Create employees for selected'}
          </button>
        </div>
      </div>

      {!mayMap && (
        <p className="text-sm text-amber-700">
          You can see this list but not change it. mappings.manage is required.
        </p>
      )}

      {result && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">
          {result}
        </div>
      )}

      {(error || mutationError) && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">
          {(error ?? mutationError) instanceof Error
            ? (error ?? mutationError)!.message
            : String(error ?? mutationError)}
        </div>
      )}

      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-slate-200 bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
            <tr>
              <th className="px-3 py-2">
                <input
                  type="checkbox"
                  aria-label="Select every identifier seen under one name"
                  disabled={!mayMap || unambiguous.length === 0}
                  checked={unambiguous.length > 0 && selected.size === unambiguous.length}
                  onChange={(e) =>
                    setSelected(e.target.checked ? new Set(unambiguous.map(rowKey)) : new Set())
                  }
                />
              </th>
              <th className="px-3 py-2">Identifier</th>
              <th className="px-3 py-2">Source</th>
              <th className="px-3 py-2">Name in source</th>
              <th className="px-3 py-2">Department</th>
              <th className="px-3 py-2">Punches</th>
              <th className="px-3 py-2">Seen</th>
              <th className="px-3 py-2"></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {isPending && (
              <tr><td colSpan={8} className="px-3 py-6 text-center text-slate-500">Loading…</td></tr>
            )}
            {!isPending && rows.length === 0 && (
              <tr>
                <td colSpan={8} className="px-3 py-6 text-center text-slate-500">
                  Nothing unmapped. Every imported identifier has an employee.
                </td>
              </tr>
            )}
            {rows.map((row) => {
              const key = rowKey(row)
              const ambiguous = (row.names?.length ?? 0) > 1
              return (
                <tr key={key} className="align-top hover:bg-slate-50">
                  <td className="px-3 py-2">
                    <input
                      type="checkbox"
                      aria-label={`Select ${row.identifier_value}`}
                      disabled={!mayMap || ambiguous}
                      checked={selected.has(key)}
                      onChange={(e) =>
                        setSelected((prev) => {
                          const next = new Set(prev)
                          if (e.target.checked) next.add(key)
                          else next.delete(key)
                          return next
                        })
                      }
                    />
                  </td>
                  <td className="whitespace-nowrap px-3 py-2 font-mono text-xs">
                    {row.identifier_value}
                    <span className="ml-1 text-slate-400">{row.source_identifier_type}</span>
                  </td>
                  <td className="px-3 py-2">
                    <span className="rounded bg-slate-100 px-1.5 py-0.5 text-xs">
                      {row.source_sheet}
                    </span>
                  </td>
                  <td className="px-3 py-2">
                    {row.names?.join(', ') ?? '—'}
                    {ambiguous && (
                      <span className="ml-1 rounded bg-amber-100 px-1.5 py-0.5 text-xs text-amber-800">
                        {row.names!.length} names — review
                      </span>
                    )}
                  </td>
                  <td className="px-3 py-2">{row.departments?.join(', ') ?? '—'}</td>
                  <td className="px-3 py-2">{formatCount(row.punch_count)}</td>
                  <td className="whitespace-nowrap px-3 py-2 text-xs text-slate-500">
                    {row.first_seen === row.last_seen
                      ? row.first_seen
                      : `${row.first_seen} → ${row.last_seen}`}
                  </td>
                  <td className="px-3 py-2">
                    <button
                      type="button"
                      disabled={!mayMap || busy}
                      onClick={() => setLinking(linking === key ? null : key)}
                      className="rounded border border-slate-300 px-2 py-1 text-xs disabled:opacity-40"
                    >
                      {linking === key ? 'Cancel' : 'Link to existing'}
                    </button>
                    {linking === key && (
                      <LinkToExisting
                        row={row}
                        busy={busy}
                        onLink={(employeeId) => linkExisting.mutate({ row, employeeId })}
                      />
                    )}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>

      <div className="flex items-center justify-between text-sm text-slate-600">
        <span>
          {total === 0
            ? 'No unmapped identifiers'
            : `${formatCount(page * PAGE_SIZE + 1)}–${formatCount(
                Math.min((page + 1) * PAGE_SIZE, total),
              )} of ${formatCount(total)}`}
        </span>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => { setPage((p) => Math.max(0, p - 1)); setSelected(new Set()) }}
            disabled={page === 0}
            className="rounded-md border border-slate-300 px-3 py-1.5 disabled:opacity-40"
          >
            Previous
          </button>
          <button
            type="button"
            onClick={() => { setPage((p) => p + 1); setSelected(new Set()) }}
            disabled={(page + 1) * PAGE_SIZE >= total}
            className="rounded-md border border-slate-300 px-3 py-1.5 disabled:opacity-40"
          >
            Next
          </button>
        </div>
      </div>

      <p className="text-xs text-slate-500">
        Create makes one employee per identifier and merges nothing. Two identifiers become the same
        person only through Link, and only because you said so. Which identifier is authoritative
        per worksheet is still an open question (PRD §19), so neither action assumes one.
      </p>
    </div>
  )
}
