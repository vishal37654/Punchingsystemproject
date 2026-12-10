/**
 * Browse the normalized punch events.
 *
 * Reads punch_events, not the raw tables: this is the analytics layer, and the
 * source_sheet column is what lets a row say which worksheet it came from.
 *
 * Paging, filtering and searching happen in the database. Pulling the whole
 * table into the browser would work today at a few hundred rows and stop
 * working quietly once a year of imports has accumulated - so "Show 100
 * entries" is a page size, not a client-side slice, and Search is a query, not
 * a filter over what happens to be loaded.
 */

import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { Columns3, Filter, Search } from 'lucide-react'
import { useState } from 'react'

import { DateRangePicker, type CivilRange } from '@/components/DateRangePicker'
import { formatCivilDMY, toCivil } from '@/lib/civil'
import { supabase } from '@/lib/supabase'
import { cn, formatCount } from '@/lib/utils'

const PAGE_SIZES = [10, 25, 50, 100] as const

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
  punch_date: string
  punch_time: string | null
  event_semantics_status: string
}

type ColumnKey =
  | 'sno'
  | 'date'
  | 'time'
  | 'source'
  | 'identifier'
  | 'name'
  | 'department'
  | 'status'

const COLUMNS: { key: ColumnKey; label: string; locked?: boolean }[] = [
  { key: 'sno', label: 'S.No', locked: true },
  { key: 'date', label: 'Date', locked: true },
  { key: 'time', label: 'Time' },
  { key: 'source', label: 'Source' },
  { key: 'identifier', label: 'Identifier' },
  { key: 'name', label: 'Name' },
  { key: 'department', label: 'Department' },
  { key: 'status', label: 'Status' },
]

/** punch_events.event_semantics_status is CONFIRMED or UNCONFIRMED, and
 *  nothing else - so neither is this.
 *
 *  CONFIRMED is not assumed for anything. The meaning of the EXECUTIVE sheet's
 *  time column is still an open question (spec 19), so every row there reads
 *  UNCONFIRMED, and the pill says it in amber rather than dressing it green.
 *  The word is on the pill, not only the colour. */
function StatusPill({ status }: { status: string }) {
  const confirmed = status === 'CONFIRMED'
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium',
        confirmed ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-700',
      )}
    >
      <span
        className={cn('size-1.5 rounded-full', confirmed ? 'bg-emerald-500' : 'bg-amber-500')}
        aria-hidden
      />
      {confirmed ? 'Confirmed' : 'Unconfirmed'}
    </span>
  )
}

export function PunchExplorerPage() {
  const [range, setRange] = useState<CivilRange>(() => {
    const start = new Date()
    start.setDate(start.getDate() - 29)
    return { from: toCivil(start), to: toCivil(new Date()) }
  })
  const [source, setSource] = useState<string>('all')
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(0)
  const [pageSize, setPageSize] = useState<number>(10)
  const [filtersOpen, setFiltersOpen] = useState(true)
  const [columnsOpen, setColumnsOpen] = useState(false)
  const [hidden, setHidden] = useState<Set<ColumnKey>>(() => new Set())

  const shown = COLUMNS.filter((c) => !hidden.has(c.key))

  const { data, error, isPending } = useQuery({
    queryKey: ['punch-events', range, source, search, page, pageSize],
    placeholderData: keepPreviousData,
    queryFn: async () => {
      let query = supabase
        .from('punch_events')
        .select(
          'id, source_sheet, source_employee_identifier, employee_name_snapshot,' +
            ' department_snapshot, punch_date, punch_time, event_semantics_status',
          { count: 'exact' },
        )
        .gte('punch_date', range.from)
        .lte('punch_date', range.to)
        .order('punch_date', { ascending: false })
        .order('punch_time', { ascending: true, nullsFirst: false })
        .range(page * pageSize, page * pageSize + pageSize - 1)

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

  const resetPage = <T,>(setter: (value: T) => void) => (value: T) => {
    setter(value)
    setPage(0)
  }

  const total = data?.count ?? 0
  const firstRow = total === 0 ? 0 : page * pageSize + 1
  const lastRow = Math.min((page + 1) * pageSize, total)

  const cell = (key: ColumnKey, row: PunchRow, index: number) => {
    switch (key) {
      case 'sno':
        return <span className="font-semibold text-slate-500">{firstRow + index}</span>
      case 'date':
        return formatCivilDMY(row.punch_date)
      case 'time':
        return <span className="font-mono text-xs">{row.punch_time ?? '—'}</span>
      case 'source':
        return (
          <span className="rounded-md bg-accent-50 px-2 py-0.5 text-xs font-medium text-accent-700">
            {row.source_sheet}
          </span>
        )
      case 'identifier':
        return <span className="font-mono text-xs">{row.source_employee_identifier}</span>
      case 'name':
        return row.employee_name_snapshot ?? '—'
      case 'department':
        return row.department_snapshot ?? '—'
      case 'status':
        return <StatusPill status={row.event_semantics_status} />
    }
  }

  return (
    <div className="space-y-4">
      <header>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">Punch Explorer</h1>
        <p className="text-sm text-slate-500">
          Source rows as imported. A row is a punch, not a meal.
        </p>
      </header>

      <section className="card p-4">
        <div className="flex items-center justify-between">
          <h2 className="section-title">
            <Filter className="size-3.5 text-accent-500" aria-hidden />
            Filters
          </h2>
          <button
            type="button"
            onClick={() => setFiltersOpen((v) => !v)}
            aria-expanded={filtersOpen}
            className="text-xs text-slate-500 hover:text-slate-800"
          >
            {filtersOpen ? 'Hide' : 'Show'}
          </button>
        </div>

        {filtersOpen && (
          <div className="mt-3 flex flex-wrap items-end gap-4">
            <label className="text-sm">
              <span className="block text-xs font-medium text-slate-600">Source worksheet</span>
              <select
                value={source}
                onChange={(e) => resetPage(setSource)(e.target.value)}
                className="well mt-1 w-56 px-3 py-2 text-sm"
              >
                {SOURCES.map((s) => (
                  <option key={s.value} value={s.value}>{s.label}</option>
                ))}
              </select>
            </label>
            <div className="ml-auto">
              <span className="block text-xs font-medium text-slate-600">Date range</span>
              <div className="mt-1">
                <DateRangePicker value={range} onChange={resetPage(setRange)} />
              </div>
            </div>
          </div>
        )}
      </section>

      {error && (
        <div className="rounded-xl bg-rose-50 p-4 text-sm text-rose-800">
          {error instanceof Error ? error.message : String(error)}
        </div>
      )}

      <section className="card overflow-hidden">
        {/* Toolbar: page size on the left, search and column control on the
            right, matching where a reader looks for each. */}
        <div className="flex flex-wrap items-center justify-between gap-3 p-4">
          <label className="flex items-center gap-2 text-sm text-slate-600">
            Show
            <select
              value={pageSize}
              onChange={(e) => resetPage(setPageSize)(Number(e.target.value))}
              className="well px-2 py-1.5 text-sm"
            >
              {PAGE_SIZES.map((n) => (
                <option key={n} value={n}>{n}</option>
              ))}
            </select>
            entries
          </label>

          <div className="flex items-center gap-2">
            <label className="flex items-center gap-2 text-sm text-slate-600">
              <span className="hidden sm:inline">Search:</span>
              <span className="relative">
                <Search
                  className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-slate-400"
                  aria-hidden
                />
                <input
                  type="search"
                  value={search}
                  placeholder="Code or name"
                  aria-label="Search by employee code or name"
                  onChange={(e) => resetPage(setSearch)(e.target.value)}
                  className="well w-56 py-2 pl-8 pr-3 text-sm"
                />
              </span>
            </label>

            <div className="relative">
              <button
                type="button"
                onClick={() => setColumnsOpen((v) => !v)}
                aria-expanded={columnsOpen}
                className="inline-flex items-center gap-1.5 rounded-lg bg-accent-600 px-3 py-2 text-sm font-medium text-white hover:bg-accent-700"
              >
                <Columns3 className="size-4" aria-hidden />
                Columns
              </button>
              {columnsOpen && (
                <div className="absolute right-0 z-20 mt-2 w-52 rounded-xl bg-white p-2 shadow-[0_24px_60px_-20px_rgb(15_23_42/0.35)]">
                  {COLUMNS.map((column) => (
                    <label
                      key={column.key}
                      className={cn(
                        'flex items-center gap-2 rounded-lg px-2 py-1.5 text-sm',
                        column.locked ? 'text-slate-400' : 'text-slate-700 hover:bg-slate-50',
                      )}
                    >
                      <input
                        type="checkbox"
                        checked={!hidden.has(column.key)}
                        disabled={column.locked}
                        onChange={() =>
                          setHidden((current) => {
                            const next = new Set(current)
                            if (next.has(column.key)) next.delete(column.key)
                            else next.add(column.key)
                            return next
                          })
                        }
                      />
                      {column.label}
                    </label>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>

        <div className="overflow-x-auto px-4 pb-4">
          <table className="w-full border-separate border-spacing-0 text-left text-sm">
            <thead>
              <tr className="bg-navy-800 text-xs font-semibold text-white">
                {shown.map((column, i) => (
                  <th
                    key={column.key}
                    scope="col"
                    className={cn(
                      'whitespace-nowrap px-4 py-3',
                      i === 0 && 'rounded-l-xl',
                      i === shown.length - 1 && 'rounded-r-xl',
                    )}
                  >
                    {column.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {isPending && (
                <tr>
                  <td colSpan={shown.length} className="px-4 py-10 text-center text-slate-500">
                    Loading…
                  </td>
                </tr>
              )}
              {!isPending && data?.rows.length === 0 && (
                <tr>
                  <td colSpan={shown.length} className="px-4 py-10 text-center text-slate-500">
                    No punches in this range.
                  </td>
                </tr>
              )}
              {data?.rows.map((row, index) => (
                <tr
                  key={row.id}
                  className={cn(
                    'text-slate-700',
                    index % 2 === 1 ? 'bg-slate-50/80' : 'bg-white',
                    'hover:bg-accent-50',
                  )}
                >
                  {shown.map((column) => (
                    <td key={column.key} className="whitespace-nowrap px-4 py-3">
                      {cell(column.key, row, index)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 px-4 py-3 text-sm text-slate-600">
          <span>
            {total === 0
              ? 'No rows'
              : `Showing ${formatCount(firstRow)} to ${formatCount(lastRow)} of ${formatCount(total)} entries`}
          </span>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setPage((p) => Math.max(0, p - 1))}
              disabled={page === 0}
              className="rounded-lg border border-slate-200 px-3 py-1.5 hover:bg-slate-50 disabled:opacity-40"
            >
              Previous
            </button>
            <button
              type="button"
              onClick={() => setPage((p) => p + 1)}
              disabled={lastRow >= total}
              className="rounded-lg border border-slate-200 px-3 py-1.5 hover:bg-slate-50 disabled:opacity-40"
            >
              Next
            </button>
          </div>
        </div>
      </section>

      <p className="text-xs text-slate-500">
        Columns hold the source text as it was on the day of import. Contractor and Door are stored
        for CONTRACT LIST rows and are not shown here. Search and paging run in the database, so a
        match outside the current page is still found.
      </p>
    </div>
  )
}
