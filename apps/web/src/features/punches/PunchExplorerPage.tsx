/**
 * Browse the normalized punch events.
 *
 * Reads punch_events, not the raw tables: this is the analytics layer, and the
 * source_sheet column is what lets a row say which worksheet it came from.
 *
 * Paging and filtering happen in the database. Pulling the whole table into the
 * browser would work today at a few hundred rows and stop working quietly once
 * a year of imports has accumulated.
 */

import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { format, subDays } from 'date-fns'
import { useState } from 'react'

import { supabase } from '@/lib/supabase'
import { formatCount } from '@/lib/utils'

const PAGE_SIZE = 50

const SOURCES = [
  { value: 'all', label: 'Both worksheets' },
  { value: 'CONTRACT', label: 'CONTRACT LIST' },
  { value: 'EXECUTIVE', label: 'EXECUTIVES ASSOCIATES APPRENTIC' },
] as const

type PunchRow = {
  id: string
  source_sheet: 'CONTRACT' | 'EXECUTIVE'
  source_employee_identifier: string
  employee_name_snapshot: string | null
  department_snapshot: string | null
  contractor_snapshot: string | null
  location_snapshot: string | null
  punch_date: string
  punch_time: string | null
  employee_id: string | null
  event_semantics_status: string
}

export function PunchExplorerPage() {
  const [from, setFrom] = useState(() => format(subDays(new Date(), 29), 'yyyy-MM-dd'))
  const [to, setTo] = useState(() => format(new Date(), 'yyyy-MM-dd'))
  const [source, setSource] = useState<string>('all')
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(0)

  const { data, error, isPending } = useQuery({
    queryKey: ['punch-events', from, to, source, search, page],
    placeholderData: keepPreviousData,
    queryFn: async () => {
      let query = supabase
        .from('punch_events')
        .select(
          'id, source_sheet, source_employee_identifier, employee_name_snapshot,' +
            ' department_snapshot, contractor_snapshot, location_snapshot,' +
            ' punch_date, punch_time, employee_id, event_semantics_status',
          { count: 'exact' },
        )
        .gte('punch_date', from)
        .lte('punch_date', to)
        .order('punch_date', { ascending: false })
        .order('punch_time', { ascending: true, nullsFirst: false })
        .range(page * PAGE_SIZE, page * PAGE_SIZE + PAGE_SIZE - 1)

      if (source !== 'all') query = query.eq('source_sheet', source)

      if (search.trim() !== '') {
        // Identifier or name. Commas would be read as separators by PostgREST's
        // `or`, so they are stripped rather than escaped into something subtler.
        const term = search.trim().replace(/[,()]/g, '')
        query = query.or(
          `source_employee_identifier.ilike.%${term}%,employee_name_snapshot.ilike.%${term}%`,
        )
      }

      const { data, count, error } = await query
      if (error) throw error
      return { rows: (data ?? []) as unknown as PunchRow[], count: count ?? 0 }
    },
  })

  const onFilterChange = <T,>(setter: (value: T) => void) => (value: T) => {
    setter(value)
    setPage(0)
  }

  const total = data?.count ?? 0
  const firstRow = total === 0 ? 0 : page * PAGE_SIZE + 1
  const lastRow = Math.min((page + 1) * PAGE_SIZE, total)

  return (
    <div className="space-y-4">
      <header>
        <h1 className="text-xl font-semibold text-slate-900">Punch Explorer</h1>
        <p className="text-sm text-slate-500">
          Source rows as imported. A row is a punch, not a meal.
        </p>
      </header>

      <div className="grid gap-3 rounded-xl border border-slate-200 bg-white p-4 sm:grid-cols-2 lg:grid-cols-4">
        <label className="text-sm">
          <span className="block font-medium text-slate-700">From</span>
          <input
            type="date"
            value={from}
            onChange={(e) => onFilterChange(setFrom)(e.target.value)}
            className="mt-1 w-full rounded-md border border-slate-300 px-2 py-1.5"
          />
        </label>
        <label className="text-sm">
          <span className="block font-medium text-slate-700">To</span>
          <input
            type="date"
            value={to}
            onChange={(e) => onFilterChange(setTo)(e.target.value)}
            className="mt-1 w-full rounded-md border border-slate-300 px-2 py-1.5"
          />
        </label>
        <label className="text-sm">
          <span className="block font-medium text-slate-700">Source worksheet</span>
          <select
            value={source}
            onChange={(e) => onFilterChange(setSource)(e.target.value)}
            className="mt-1 w-full rounded-md border border-slate-300 px-2 py-1.5"
          >
            {SOURCES.map((s) => (
              <option key={s.value} value={s.value}>{s.label}</option>
            ))}
          </select>
        </label>
        <label className="text-sm">
          <span className="block font-medium text-slate-700">Employee code or name</span>
          <input
            type="search"
            value={search}
            placeholder="e.g. 0012 or ASHA"
            onChange={(e) => onFilterChange(setSearch)(e.target.value)}
            className="mt-1 w-full rounded-md border border-slate-300 px-2 py-1.5"
          />
        </label>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">
          {error instanceof Error ? error.message : String(error)}
        </div>
      )}

      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-slate-200 bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
            <tr>
              <th className="px-3 py-2">Date</th>
              <th className="px-3 py-2">Time</th>
              <th className="px-3 py-2">Source</th>
              <th className="px-3 py-2">Identifier</th>
              <th className="px-3 py-2">Name</th>
              <th className="px-3 py-2">Department</th>
              <th className="px-3 py-2">Contractor</th>
              <th className="px-3 py-2">Door</th>
              <th className="px-3 py-2">Employee</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {isPending && (
              <tr><td colSpan={9} className="px-3 py-6 text-center text-slate-500">Loading…</td></tr>
            )}
            {!isPending && data?.rows.length === 0 && (
              <tr>
                <td colSpan={9} className="px-3 py-6 text-center text-slate-500">
                  No punches in this range.
                </td>
              </tr>
            )}
            {data?.rows.map((row) => (
              <tr key={row.id} className="hover:bg-slate-50">
                <td className="whitespace-nowrap px-3 py-2">{row.punch_date}</td>
                <td className="whitespace-nowrap px-3 py-2 font-mono text-xs">
                  {row.punch_time ?? '—'}
                </td>
                <td className="px-3 py-2">
                  <span className="rounded bg-slate-100 px-1.5 py-0.5 text-xs">
                    {row.source_sheet}
                  </span>
                </td>
                <td className="whitespace-nowrap px-3 py-2 font-mono text-xs">
                  {row.source_employee_identifier}
                </td>
                <td className="px-3 py-2">{row.employee_name_snapshot ?? '—'}</td>
                <td className="px-3 py-2">{row.department_snapshot ?? '—'}</td>
                <td className="px-3 py-2">{row.contractor_snapshot ?? '—'}</td>
                <td className="px-3 py-2">{row.location_snapshot ?? '—'}</td>
                <td className="px-3 py-2">
                  {row.employee_id ? (
                    <span className="text-emerald-700">mapped</span>
                  ) : (
                    <span className="text-amber-700">unmapped</span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="flex items-center justify-between text-sm text-slate-600">
        <span>
          {total === 0
            ? 'No rows'
            : `${formatCount(firstRow)}–${formatCount(lastRow)} of ${formatCount(total)}`}
        </span>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => setPage((p) => Math.max(0, p - 1))}
            disabled={page === 0}
            className="rounded-md border border-slate-300 px-3 py-1.5 disabled:opacity-40"
          >
            Previous
          </button>
          <button
            type="button"
            onClick={() => setPage((p) => p + 1)}
            disabled={lastRow >= total}
            className="rounded-md border border-slate-300 px-3 py-1.5 disabled:opacity-40"
          >
            Next
          </button>
        </div>
      </div>

      <p className="text-xs text-slate-500">
        Snapshot columns hold the source text as it was on the day of import. “Unmapped” means the
        identifier has no approved employee record yet; employees are never matched by name.
      </p>
    </div>
  )
}
