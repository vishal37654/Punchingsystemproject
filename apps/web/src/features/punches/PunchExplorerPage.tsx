/**
 * Browse the normalized punch events.
 *
 * Reads punch_events, not the raw tables: this is the analytics layer, and
 * category_snapshot is what lets a row say which role it belongs to. The role
 * is the workbook's own Category wording, copied through and never
 * interpreted; see lib/roles.ts.
 *
 * Paging, filtering and searching happen in the database. Pulling the whole
 * table into the browser would work today at a few hundred rows and stop
 * working quietly once a year of imports has accumulated - so "Show 100
 * entries" is a page size, not a client-side slice, and Search is a query, not
 * a filter over what happens to be loaded.
 */

import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { Filter, Search } from 'lucide-react'
import { useState } from 'react'

import { DateRangePicker, type CivilRange } from '@/components/DateRangePicker'
import { formatCivilDMY, toCivil } from '@/lib/civil'
import { roleFromKey, roleKey, roleLabel } from '@/lib/roles'
import { supabase } from '@/lib/supabase'
import { cn, formatCount } from '@/lib/utils'

const PAGE_SIZES = [10, 25, 50, 100] as const

const ALL_ROLES = 'all'
const ALL_DEPARTMENTS = 'all'

type PunchRow = {
  id: string
  source_sheet: 'CONTRACT' | 'EXECUTIVE'
  category_snapshot: string | null
  source_employee_identifier: string
  employee_name_snapshot: string | null
  department_snapshot: string | null
  punch_date: string
  punch_time: string | null
}

type RoleOption = { source_sheet: 'CONTRACT' | 'EXECUTIVE'; category: string | null }

type ColumnKey = 'sno' | 'date' | 'time' | 'role' | 'identifier' | 'name' | 'department'

/** `center` is for the columns whose cell is a badge or a counter rather than
 *  text: a pill centred under a left-aligned heading reads as misaligned. */
const COLUMNS: { key: ColumnKey; label: string; center?: boolean }[] = [
  { key: 'sno', label: 'S.No', center: true },
  { key: 'date', label: 'Date' },
  { key: 'time', label: 'Time' },
  { key: 'role', label: 'Role', center: true },
  { key: 'identifier', label: 'Identifier' },
  { key: 'name', label: 'Name' },
  { key: 'department', label: 'Department' },
]

export function PunchExplorerPage() {
  const [range, setRange] = useState<CivilRange>(() => {
    const start = new Date()
    start.setDate(start.getDate() - 29)
    return { from: toCivil(start), to: toCivil(new Date()) }
  })
  const [role, setRole] = useState<string>(ALL_ROLES)
  const [department, setDepartment] = useState<string>(ALL_DEPARTMENTS)
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(0)
  const [pageSize, setPageSize] = useState<number>(10)
  const [filtersOpen, setFiltersOpen] = useState(true)

  /** The roles present in the chosen range, from the same RPC the dashboard
   *  uses, so the two pages can never disagree about what the roles are. */
  const roles = useQuery({
    queryKey: ['punch-roles', range],
    queryFn: async () => {
      const { data, error } = await supabase.rpc('get_punch_roles', {
        p_from: range.from,
        p_to: range.to,
      })
      if (error) throw error
      return (data ?? []) as RoleOption[]
    },
  })

  /** Scoped to the chosen range and role, so the list never offers a
   *  department that would come back empty. */
  const departments = useQuery({
    queryKey: ['punch-departments', range, role],
    queryFn: async () => {
      const parts = role === ALL_ROLES ? null : roleFromKey(role)
      const { data, error } = await supabase.rpc('get_punch_departments', {
        p_from: range.from,
        p_to: range.to,
        p_sheet: parts?.source_sheet ?? null,
        p_category: parts?.category ?? null,
      })
      if (error) throw error
      return (data ?? []) as { department: string; punches: number }[]
    },
  })

  const { data, error, isPending } = useQuery({
    queryKey: ['punch-events', range, role, department, search, page, pageSize],
    placeholderData: keepPreviousData,
    queryFn: async () => {
      let query = supabase
        .from('punch_events')
        .select(
          'id, source_sheet, category_snapshot, source_employee_identifier,' +
            ' employee_name_snapshot, department_snapshot, punch_date, punch_time',
          { count: 'exact' },
        )
        .gte('punch_date', range.from)
        .lte('punch_date', range.to)
        .order('punch_date', { ascending: false })
        .order('punch_time', { ascending: true, nullsFirst: false })
        .range(page * pageSize, page * pageSize + pageSize - 1)

      if (role !== ALL_ROLES) {
        // A role is a sheet AND a category, and the EXECUTIVE sheet's category
        // is null - which `.eq` would never match, so it is asked for by name.
        const parts = roleFromKey(role)
        query = query.eq('source_sheet', parts.source_sheet)
        query =
          parts.category === null
            ? query.is('category_snapshot', null)
            : query.eq('category_snapshot', parts.category)
      }

      if (department !== ALL_DEPARTMENTS) query = query.eq('department_snapshot', department)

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
      case 'role':
        return (
          <span className="rounded-md bg-accent-50 px-2 py-0.5 text-xs font-medium text-accent-700">
            {roleLabel({ source_sheet: row.source_sheet, category: row.category_snapshot })}
          </span>
        )
      case 'identifier':
        return <span className="font-mono text-xs">{row.source_employee_identifier}</span>
      case 'name':
        return row.employee_name_snapshot ?? '—'
      case 'department':
        return row.department_snapshot ?? '—'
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
              <span className="block text-xs font-medium text-slate-600">Role</span>
              <select
                value={role}
                onChange={(e) => {
                  // A department from the old role may not exist in the new
                  // one, which would silently return nothing.
                  setDepartment(ALL_DEPARTMENTS)
                  resetPage(setRole)(e.target.value)
                }}
                className="well mt-1 w-72 px-3 py-2 text-sm"
              >
                <option value={ALL_ROLES}>All roles</option>
                {(roles.data ?? []).map((option) => (
                  <option key={roleKey(option)} value={roleKey(option)}>
                    {roleLabel(option)}
                  </option>
                ))}
              </select>
            </label>
            <label className="text-sm">
              <span className="block text-xs font-medium text-slate-600">Department</span>
              <select
                value={department}
                onChange={(e) => resetPage(setDepartment)(e.target.value)}
                className="well mt-1 w-64 px-3 py-2 text-sm"
              >
                <option value={ALL_DEPARTMENTS}>All departments</option>
                {(departments.data ?? []).map((d) => (
                  <option key={d.department} value={d.department}>
                    {d.department} ({formatCount(Number(d.punches))})
                  </option>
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

          </div>
        </div>

        <div className="overflow-x-auto px-4 pb-4">
          <table className="w-full border-separate border-spacing-0 text-left text-sm">
            <thead>
              <tr className="bg-accent-600 text-xs font-semibold text-white">
                {COLUMNS.map((column, i) => (
                  <th
                    key={column.key}
                    scope="col"
                    className={cn(
                      'whitespace-nowrap px-4 py-3',
                      column.center && 'text-center',
                      i === 0 && 'rounded-l-xl',
                      i === COLUMNS.length - 1 && 'rounded-r-xl',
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
                  <td colSpan={COLUMNS.length} className="px-4 py-10 text-center text-slate-500">
                    Loading…
                  </td>
                </tr>
              )}
              {!isPending && data?.rows.length === 0 && (
                <tr>
                  <td colSpan={COLUMNS.length} className="px-4 py-10 text-center text-slate-500">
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
                  {COLUMNS.map((column) => (
                    <td
                      key={column.key}
                      className={cn('whitespace-nowrap px-4 py-3', column.center && 'text-center')}
                    >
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
    </div>
  )
}
