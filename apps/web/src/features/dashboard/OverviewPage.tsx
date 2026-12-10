import { useQuery } from '@tanstack/react-query'
import { format, subDays } from 'date-fns'
import { useState } from 'react'
import { supabase } from '@/lib/supabase'
import { formatCount } from '@/lib/utils'

/** Matches the get_dashboard_summary RPC in supabase/migrations. */
type DashboardSummary = {
  total_punch_rows: number
  unique_employees: number
  departments: number
  contractors: number
  canteen_locations: number
  duplicate_candidates: number
  rejected_rows: number
  last_import_at: string | null
}

const SOURCES = [
  { value: 'all', label: 'Both worksheets' },
  { value: 'CONTRACT', label: 'CONTRACT LIST' },
  { value: 'EXECUTIVE', label: 'EXECUTIVES ASSOCIATES APPRENTIC' },
] as const

function Kpi({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className="card p-5">
      <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">{label}</p>
      <p className="mt-1 text-3xl font-bold text-slate-900">{value}</p>
      {note && <p className="mt-1 text-xs text-slate-400">{note}</p>}
    </div>
  )
}

/** Renders a tile only when its count is above zero. */
function whenAny(value: number | undefined, render: (value: number) => React.ReactNode) {
  return Number(value ?? 0) > 0 ? render(Number(value)) : null
}

export function OverviewPage() {
  const [from, setFrom] = useState(() => format(subDays(new Date(), 29), 'yyyy-MM-dd'))
  const [to, setTo] = useState(() => format(new Date(), 'yyyy-MM-dd'))
  const [source, setSource] = useState<string>('all')
  const [department, setDepartment] = useState<string>('all')

  /** Scoped to the same range and worksheet, so the list never offers a
   *  department that would come back empty. */
  const departments = useQuery({
    queryKey: ['punch-departments', from, to, source],
    queryFn: async () => {
      const { data, error } = await supabase.rpc('get_punch_departments', {
        p_from: from,
        p_to: to,
        p_sheet: source === 'all' ? null : source,
      })
      if (error) throw error
      return (data ?? []) as { department: string; punches: number }[]
    },
  })

  const { data, error, isPending } = useQuery({
    queryKey: ['dashboard-summary', from, to, source, department],
    queryFn: async () => {
      const { data, error } = await supabase.rpc('get_dashboard_summary', {
        p_from: from,
        p_to: to,
        p_source: source === 'all' ? null : source,
        p_department: department === 'all' ? null : department,
      })
      if (error) throw error
      return (Array.isArray(data) ? data[0] : data) as DashboardSummary | null
    },
  })

  const sourceLabel = SOURCES.find((option) => option.value === source)?.label ?? source

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">Overview</h1>
        {/* Every KPI must state its source and date scope (PRD 9.2). */}
        <p className="mt-1 text-sm text-slate-600">
          {sourceLabel} · {from} to {to}
          {department !== 'all' && ` · ${department}`}
        </p>
      </header>

      <form className="card flex flex-wrap items-end gap-3 p-4">
        <div>
          <label htmlFor="from" className="block text-xs font-medium text-slate-700">
            From
          </label>
          <input
            id="from"
            type="date"
            value={from}
            max={to}
            onChange={(event) => setFrom(event.target.value)}
            className="mt-1 rounded-md border border-slate-300 px-2 py-1.5 text-sm"
          />
        </div>
        <div>
          <label htmlFor="to" className="block text-xs font-medium text-slate-700">
            To
          </label>
          <input
            id="to"
            type="date"
            value={to}
            min={from}
            onChange={(event) => setTo(event.target.value)}
            className="mt-1 rounded-md border border-slate-300 px-2 py-1.5 text-sm"
          />
        </div>
        <div>
          <label htmlFor="source" className="block text-xs font-medium text-slate-700">
            Source worksheet
          </label>
          <select
            id="source"
            value={source}
            onChange={(event) => {
              // A department from the old worksheet may not exist in the new
              // one, which would silently return zeroes.
              setDepartment('all')
              setSource(event.target.value)
            }}
            className="mt-1 rounded-md border border-slate-300 px-2 py-1.5 text-sm"
          >
            {SOURCES.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="department" className="block text-xs font-medium text-slate-700">
            Department
          </label>
          <select
            id="department"
            value={department}
            onChange={(event) => setDepartment(event.target.value)}
            className="mt-1 rounded-md border border-slate-300 px-2 py-1.5 text-sm"
          >
            <option value="all">All departments</option>
            {(departments.data ?? []).map((option) => (
              <option key={option.department} value={option.department}>
                {option.department} ({formatCount(option.punches)})
              </option>
            ))}
          </select>
        </div>
      </form>

      {error && (
        <p role="alert" className="rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-900">
          Could not load the summary: {error.message}
        </p>
      )}

      <section
        aria-busy={isPending}
        className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4"
      >
        <Kpi
          label="Punch rows"
          value={formatCount(data?.total_punch_rows)}
          note={`Accepted source rows, ${formatCount(data?.rejected_rows)} rejected — not a meal count`}
        />
        <Kpi
          label="Unique employees"
          value={formatCount(data?.unique_employees)}
          note="Distinct employee codes in the source"
        />
        <Kpi label="Departments" value={formatCount(data?.departments)} />
        <Kpi
          label="Contractors"
          value={formatCount(data?.contractors)}
          note="CONTRACT LIST only"
        />
        {/* Hidden while empty. Each of these counts something that does not
            exist yet - no Door mapping is approved, nothing has been flagged -
            and a row of zeroes reads as a broken dashboard rather than as an
            empty one. They reappear the moment there is something to report.
            Rejected rows is NOT in this list: zero rejected is a reconciliation
            result, not an absence, so it moved into the Punch rows note where
            it is always visible. */}
        {whenAny(data?.canteen_locations, (value) => (
          <Kpi
            label="Canteen locations"
            value={formatCount(value)}
            note="Approved Door mappings only"
          />
        ))}
        {whenAny(data?.duplicate_candidates, (value) => (
          <Kpi label="Duplicate candidates" value={formatCount(value)} note="Flagged, never auto-deleted" />
        ))}
        <Kpi
          label="Last successful import"
          value={data?.last_import_at ? format(new Date(data.last_import_at), 'dd MMM yyyy HH:mm') : '—'}
          note="Data freshness"
        />
      </section>

      <p className="text-xs text-slate-500">
        Totals reconcile to accepted source rows for the selected scope only. Tiles with nothing to
        report are hidden until they have something. Rejected rows are counted per import batch, so
        a department filter does not reach them: a rejected row never became a punch.
      </p>
    </div>
  )
}
