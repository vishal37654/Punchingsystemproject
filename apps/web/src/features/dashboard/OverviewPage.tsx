import { useQuery } from '@tanstack/react-query'
import { format, subDays } from 'date-fns'
import { useState } from 'react'
import { supabase } from '@/lib/supabase'
import { formatCount } from '@/lib/utils'

/** Matches the get_dashboard_summary RPC in supabase/migrations. */
type DashboardSummary = {
  total_punch_rows: number
  unique_employees: number
  unmapped_source_employees: number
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
    <div className="rounded-xl border border-slate-200 bg-white p-4">
      <p className="text-xs font-medium uppercase tracking-wide text-slate-500">{label}</p>
      <p className="mt-1 text-2xl font-semibold text-slate-900">{value}</p>
      {note && <p className="mt-1 text-xs text-slate-500">{note}</p>}
    </div>
  )
}

export function OverviewPage() {
  const [from, setFrom] = useState(() => format(subDays(new Date(), 29), 'yyyy-MM-dd'))
  const [to, setTo] = useState(() => format(new Date(), 'yyyy-MM-dd'))
  const [source, setSource] = useState<string>('all')

  const { data, error, isPending } = useQuery({
    queryKey: ['dashboard-summary', from, to, source],
    queryFn: async () => {
      const { data, error } = await supabase.rpc('get_dashboard_summary', {
        p_from: from,
        p_to: to,
        p_source: source === 'all' ? null : source,
      })
      if (error) throw error
      return (Array.isArray(data) ? data[0] : data) as DashboardSummary | null
    },
  })

  const sourceLabel = SOURCES.find((option) => option.value === source)?.label ?? source

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-xl font-semibold text-slate-900">Overview</h1>
        {/* Every KPI must state its source and date scope (PRD 9.2). */}
        <p className="mt-1 text-sm text-slate-600">
          {sourceLabel} · {from} to {to}
        </p>
      </header>

      <form className="flex flex-wrap items-end gap-3 rounded-xl border border-slate-200 bg-white p-4">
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
            onChange={(event) => setSource(event.target.value)}
            className="mt-1 rounded-md border border-slate-300 px-2 py-1.5 text-sm"
          >
            {SOURCES.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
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
          note="Accepted source rows — not a meal count"
        />
        <Kpi
          label="Unique employees"
          value={formatCount(data?.unique_employees)}
          note="Distinct mapped canonical employees"
        />
        <Kpi
          label="Unmapped source IDs"
          value={formatCount(data?.unmapped_source_employees)}
          note="Excluded from unique employees"
        />
        <Kpi label="Departments" value={formatCount(data?.departments)} />
        <Kpi
          label="Contractors"
          value={formatCount(data?.contractors)}
          note="CONTRACT LIST only"
        />
        <Kpi
          label="Canteen locations"
          value={formatCount(data?.canteen_locations)}
          note="Approved Door mappings only"
        />
        <Kpi label="Duplicate candidates" value={formatCount(data?.duplicate_candidates)} />
        <Kpi label="Rejected rows" value={formatCount(data?.rejected_rows)} />
        <Kpi
          label="Last successful import"
          value={data?.last_import_at ? format(new Date(data.last_import_at), 'dd MMM yyyy HH:mm') : '—'}
          note="Data freshness"
        />
      </section>

      <p className="text-xs text-slate-500">
        Charts and breakdowns arrive with Milestone 4. Totals reconcile to accepted source rows for
        the selected scope only.
      </p>
    </div>
  )
}
