/**
 * Role dashboard: pick a role, see how it punches, drill into one person.
 *
 * Three levels, each a filter on the one below: role → people → one person's
 * timings. The filters sit in a single row above everything, so no chart owns
 * its own controls and every figure on screen shares one scope.
 *
 * Every number here counts punch rows. A punch is not a meal and a row is not
 * a person, and the labels say which is which rather than leaving the reader
 * to assume.
 */

import { useQuery } from '@tanstack/react-query'
import {
  ArrowLeft,
  CalendarRange,
  ChevronRight,
  Clock3,
  Table2,
  Upload,
  Users,
  X,
  type LucideIcon,
} from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  LabelList,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
  ZAxis,
} from 'recharts'

import { DateRangePicker, type CivilRange } from '@/components/DateRangePicker'
import { useAuth } from '@/features/auth/AuthProvider'
import {
  NO_TIME_WINDOW,
  formatCivilDMY,
  formatCivilRange,
  isTimeWindowSet,
  to12Hour,
  toCivil,
  toHHmm,
  type TimeWindow,
} from '@/lib/civil'
import { roleKey, roleLabel } from '@/lib/roles'
import { supabase } from '@/lib/supabase'
import { formatCount } from '@/lib/utils'
import {
  axisPropsFor,
  fillHours,
  minutesToClock,
  timeToMinutes,
  tooltipPropsFor,
  useChartMotion,
  useViz,
} from '@/lib/viz'

type Role = {
  source_sheet: 'CONTRACT' | 'EXECUTIVE'
  category: string | null
  punches: number
  people: number
  days: number
}

type Member = {
  identifier: string
  employee_name: string | null
  departments: string | null
  punches: number
  days: number
  first_punch: string | null
  last_punch: string | null
}

type TrendRow = { punch_date: string; hour: number; punches: number }
type Breakdown = { department?: string; door?: string; punches: number; people: number }
type PersonPunch = {
  id: string
  punch_date: string
  punch_time: string | null
  department_snapshot: string | null
  location_snapshot: string | null
}

function Tile({
  label,
  value,
  note,
  icon: Icon,
}: {
  label: string
  value: string
  note?: string
  icon?: LucideIcon
}) {
  return (
    <div className="card flex items-start justify-between gap-3 p-5">
      <div>
        <p className="text-3xl font-bold text-slate-900">{value}</p>
        <p className="mt-1 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
          {label}
        </p>
        {note && <p className="mt-1 text-xs text-slate-400">{note}</p>}
      </div>
      {Icon && (
        <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-accent-50 text-accent-600">
          <Icon className="size-5" aria-hidden />
        </span>
      )}
    </div>
  )
}

/** Initials from the name the import recorded; the identifier when there is
 *  no name. Never a photo: this layer holds no pictures of anyone. */
function initialsOf(text: string) {
  const parts = text.trim().split(/\s+/).filter(Boolean)
  if (parts.length === 0) return '?'
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase()
  return (parts[0]![0]! + parts[parts.length - 1]![0]!).toUpperCase()
}

/** The person this level is about, stated once at the top so no tile has to
 *  spend its number on a name. */
function PersonHeader({
  name,
  identifier,
  role,
  scope,
}: {
  name: string
  identifier: string
  role: string
  scope: string
}) {
  return (
    <section className="card flex flex-wrap items-center gap-4 p-5">
      <span
        aria-hidden
        className="grid size-14 shrink-0 place-items-center rounded-2xl bg-accent-600 text-lg font-bold text-white"
      >
        {initialsOf(name)}
      </span>
      <div className="min-w-0">
        <h2 className="truncate text-xl font-bold tracking-tight text-slate-900">{name}</h2>
        <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500">
          <span className="rounded-md bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] text-slate-600">
            {identifier}
          </span>
          <span className="text-slate-300" aria-hidden>
            ·
          </span>
          <span>{role}</span>
        </p>
      </div>
      <dl className="ml-auto">
        <dt className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
          In scope
        </dt>
        <dd className="text-sm font-semibold text-slate-900">{scope}</dd>
      </dl>
    </section>
  )
}

/** A figure in a row of figures: smaller than a tile, because these are
 *  context for the roles below rather than the point of the page. */
function Fact({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div>
      <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">{label}</p>
      <p className="text-xl font-bold text-slate-900">{value}</p>
      {note && <p className="text-[11px] text-slate-500">{note}</p>}
    </div>
  )
}

function ChartCard({
  title,
  subtitle,
  children,
  empty,
}: {
  title: string
  subtitle: string
  children: React.ReactNode
  empty?: string
}) {
  return (
    <div className="card p-4">
      <h3 className="text-sm font-semibold text-slate-900">{title}</h3>
      <p className="mb-3 text-xs text-slate-500">{subtitle}</p>
      {empty ? (
        <p className="py-10 text-center text-sm text-slate-500">{empty}</p>
      ) : (
        children
      )}
    </div>
  )
}

/** The scope figures the old Overview page carried, now stated once on the
 *  page that owns the scope. Counts rows and identifiers, never meals. */
type Summary = {
  total_punch_rows: number
  unique_employees: number
  departments: number
  contractors: number
  rejected_rows: number
  last_import_at: string | null
}

export function RoleDashboardPage() {
  const { permissions } = useAuth()
  const VIZ = useViz()
  const axisProps = axisPropsFor(VIZ)
  const tooltipStyle = tooltipPropsFor(VIZ)
  // The second chart starts a beat behind the first, so a screenful of charts
  // arrives in sequence rather than all moving at once.
  const motion = useChartMotion()
  const motionLate = useChartMotion(220)

  const [range, setRange] = useState<CivilRange>(() => {
    const start = new Date()
    start.setDate(start.getDate() - 29)
    return { from: toCivil(start), to: toCivil(new Date()) }
  })
  const [timeWindow, setTimeWindow] = useState<TimeWindow>(NO_TIME_WINDOW)
  const [role, setRole] = useState<Role | null>(null)
  const [person, setPerson] = useState<Member | null>(null)
  const [memberSearch, setMemberSearch] = useState('')
  /** A department, chosen from the filter or by clicking a bar. Null is no
   *  filter. This one goes to the database, so every figure on the page
   *  follows it - not just the list that happened to be loaded. */
  const [department, setDepartment] = useState<string | null>(null)

  const rpc = <T,>(fn: string, args: Record<string, unknown>) => async () => {
    const { data, error } = await supabase.rpc(fn, args)
    if (error) throw error
    return (data ?? []) as T
  }

  /** Null, not an empty string: the RPCs read a null bound as "no time filter",
   *  which is what keeps rows with no recorded time in the counts. */
  const timeActive = isTimeWindowSet(timeWindow)
  const timeArgs = {
    p_time_from: timeActive ? timeWindow.from : null,
    p_time_to: timeActive ? timeWindow.to : null,
    p_department: department,
  }

  const summary = useQuery({
    queryKey: ['dashboard-summary', range, department],
    queryFn: async () => {
      const { data, error } = await supabase.rpc('get_dashboard_summary', {
        p_from: range.from,
        p_to: range.to,
        p_source: null,
        p_department: department,
      })
      if (error) throw error
      return (Array.isArray(data) ? data[0] : data) as Summary | null
    },
  })

  const roles = useQuery({
    queryKey: ['punch-roles', range, timeArgs],
    queryFn: rpc<Role[]>('get_punch_roles', { p_from: range.from, p_to: range.to, ...timeArgs }),
  })

  /** Options for the department filter, scoped to the range and the role, so
   *  it never offers one that would come back empty. */
  const departmentOptions = useQuery({
    queryKey: ['punch-departments', range, role?.source_sheet, role?.category, timeArgs.p_time_from, timeArgs.p_time_to],
    queryFn: rpc<{ department: string; punches: number }[]>('get_punch_departments', {
      p_from: range.from,
      p_to: range.to,
      p_sheet: role?.source_sheet ?? null,
      p_category: role?.category ?? null,
      p_time_from: timeArgs.p_time_from,
      p_time_to: timeArgs.p_time_to,
    }),
  })

  /** The role card was counted under whatever filters were set when it was
   *  clicked. Clicking an hour changes those filters, so the tiles read from
   *  the current query rather than from the card that opened the view. */
  const liveRole = role
    ? ((roles.data ?? []).find((r) => roleKey(r) === roleKey(role)) ?? { ...role, punches: 0, people: 0, days: 0 })
    : null

  const roleArgs = {
    p_from: range.from,
    p_to: range.to,
    p_sheet: role?.source_sheet ?? null,
    p_category: role?.category ?? null,
    ...timeArgs,
  }

  const members = useQuery({
    queryKey: ['role-members', roleArgs],
    enabled: Boolean(role),
    queryFn: rpc<Member[]>('get_role_members', roleArgs),
  })

  // Runs with p_sheet null before a role is picked, which is every role at
  // once - so the landing view has the same hour chart as a role view.
  const trend = useQuery({
    queryKey: ['punch-trend', roleArgs],
    queryFn: rpc<TrendRow[]>('get_punch_trend', roleArgs),
  })

  const departments = useQuery({
    queryKey: ['role-departments', roleArgs],
    enabled: Boolean(role),
    queryFn: rpc<Breakdown[]>('get_role_departments', roleArgs),
  })

  const doors = useQuery({
    queryKey: ['role-doors', roleArgs],
    enabled: Boolean(role) && role?.source_sheet === 'CONTRACT',
    queryFn: rpc<Breakdown[]>('get_role_doors', roleArgs),
  })

  const personPunches = useQuery({
    queryKey: ['person-punches', range, timeArgs, role?.source_sheet, person?.identifier],
    enabled: Boolean(role && person),
    queryFn: async () => {
      let query = supabase
        .from('punch_events')
        .select('id, punch_date, punch_time, department_snapshot, location_snapshot')
        .eq('source_sheet', role!.source_sheet)
        .eq('source_employee_identifier', person!.identifier)
        .gte('punch_date', range.from)
        .lte('punch_date', range.to)
      // The same window the RPCs apply, including the wrap past midnight, so
      // one person's view never disagrees with the role they came from.
      if (department) query = query.eq('department_snapshot', department)
      if (timeActive) {
        query =
          timeWindow.from <= timeWindow.to
            ? query.gte('punch_time', timeWindow.from).lte('punch_time', timeWindow.to)
            : query.or(
                `punch_time.gte.${timeWindow.from},punch_time.lte.${timeWindow.to}`,
              )
      }
      const { data, error } = await query.order('punch_date').order('punch_time')
      if (error) throw error
      return (data ?? []) as unknown as PersonPunch[]
    },
  })

  const hourly = useMemo(() => {
    const counts = new Map<number, number>()
    for (const row of trend.data ?? []) {
      counts.set(row.hour, (counts.get(row.hour) ?? 0) + Number(row.punches))
    }
    return fillHours(counts)
  }, [trend.data])

  const busiestHour = useMemo(
    () => hourly.reduce((best, row) => (row.punches > best.punches ? row : best), hourly[0]),
    [hourly],
  )

  /** Top 8 and an explicit Other, rather than a ninth colour or a long tail. */
  const topDepartments = useMemo(() => {
    const rows = (departments.data ?? []).map((d) => ({
      name: d.department ?? 'Not recorded',
      punches: Number(d.punches),
    }))
    if (rows.length <= 9) return rows
    const head = rows.slice(0, 8)
    const tail = rows.slice(8).reduce((sum, r) => sum + r.punches, 0)
    return [...head, { name: `Other (${rows.length - 8} departments)`, punches: tail }]
  }, [departments.data])

  const filteredMembers = useMemo(() => {
    const term = memberSearch.trim().toLowerCase()
    const rows = members.data ?? []
    if (!term) return rows
    return rows.filter(
      (m) =>
        m.identifier.toLowerCase().includes(term) ||
        (m.employee_name ?? '').toLowerCase().includes(term),
    )
  }, [members.data, memberSearch])

  const personPlot = useMemo(() => {
    const dates = [...new Set((personPunches.data ?? []).map((p) => p.punch_date))].sort()
    return (personPunches.data ?? [])
      .map((p) => {
        const minutes = timeToMinutes(p.punch_time)
        if (minutes === null) return null
        return {
          x: minutes / 60,
          y: dates.indexOf(p.punch_date),
          date: p.punch_date,
          clock: minutesToClock(minutes),
          where: p.location_snapshot ?? p.department_snapshot ?? '',
        }
      })
      .filter((p): p is NonNullable<typeof p> => p !== null)
      .concat()
      .map((p) => ({ ...p, dates }))
  }, [personPunches.data])

  const personDates = personPlot[0]?.dates ?? []

  /** A column of nothing but em dashes tells the reader less than its absence
   *  does: the EXECUTIVES sheet carries neither department nor door. */
  const personColumns = useMemo(() => {
    const rows = personPunches.data ?? []
    return {
      department: rows.some((p) => (p.department_snapshot ?? '') !== ''),
      door: rows.some((p) => (p.location_snapshot ?? '') !== ''),
    }
  }, [personPunches.data])

  /** Totals across every role in scope, for the strip above the cards. */
  const totals = useMemo(() => {
    const rows = roles.data ?? []
    return {
      punches: rows.reduce((sum, r) => sum + Number(r.punches), 0),
      // People cannot be summed across roles without double counting anyone
      // who appears in two, so this is the largest role, not a total.
      biggest: rows.reduce<Role | null>(
        (best, r) => (!best || Number(r.punches) > Number(best.punches) ? r : best),
        null,
      ),
      roles: rows.length,
      days: Math.max(0, ...rows.map((r) => Number(r.days))),
    }
  }, [roles.data])

  const roleBars = useMemo(
    () =>
      (roles.data ?? []).map((r) => ({
        name: roleLabel(r),
        punches: Number(r.punches),
      })),
    [roles.data],
  )

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">Dashboard</h1>
          <nav aria-label="Scope" className="mt-1 flex flex-wrap items-center gap-1.5 text-sm">
            <span className="text-slate-500">{role ? roleLabel(role) : 'All roles'}</span>
            <span className="text-slate-300" aria-hidden>·</span>
            <span className="text-slate-500">{formatCivilRange(range.from, range.to)}</span>
            {timeActive && (
              <span className="rounded-full bg-accent-50 px-2 py-0.5 text-xs font-medium text-accent-700">
                {to12Hour(timeWindow.from)}–{to12Hour(timeWindow.to)}
              </span>
            )}
            {department && (
              <span className="rounded-full bg-accent-50 px-2 py-0.5 text-xs font-medium text-accent-700">
                {department}
              </span>
            )}
            {person && (
              <span className="rounded-full bg-accent-50 px-2 py-0.5 text-xs font-medium text-accent-700">
                {person.employee_name ?? person.identifier}
              </span>
            )}
          </nav>
        </div>
        {/* One scope control for the page: no chart carries its own. */}
        <div className="flex flex-wrap items-center gap-2">
          {role && (
            <button
              type="button"
              onClick={() => {
              setRole(null)
              setPerson(null)
              setMemberSearch('')
            }}
              className="inline-flex items-center gap-1.5 rounded-xl bg-white px-3 py-2 text-sm text-slate-600 shadow-[0_1px_2px_rgb(15_23_42/0.04),0_6px_18px_-10px_rgb(15_23_42/0.25)] hover:text-slate-900"
            >
              <ArrowLeft className="size-4" />
              All roles
            </button>
          )}
          <select
            value={department ?? ''}
            aria-label="Department"
            onChange={(e) => {
              setDepartment(e.target.value === '' ? null : e.target.value)
              setPerson(null)
            }}
            className="rounded-xl bg-white px-3 py-2 text-sm text-slate-600 shadow-[0_1px_2px_rgb(15_23_42/0.04),0_6px_18px_-10px_rgb(15_23_42/0.25)]"
          >
            <option value="">All departments</option>
            {(departmentOptions.data ?? []).map((d) => (
              <option key={d.department} value={d.department}>
                {d.department} ({formatCount(Number(d.punches))})
              </option>
            ))}
          </select>
          <DateRangePicker
            value={range}
            onChange={(next) => { setRange(next); setPerson(null) }}
            time={timeWindow}
            onTimeChange={(next) => { setTimeWindow(next); setPerson(null) }}
          />
          {/* Shown on the write permission, not the read one: a reader offered
              an upload form that the database then refuses has been lied to by
              the menu. RLS refuses it either way. */}
          {permissions.has('imports.retry') && (
            <Link
              to="/imports/upload"
              className="inline-flex items-center gap-1.5 rounded-xl bg-accent-600 px-3 py-2 text-sm font-semibold text-white shadow-[0_6px_16px_-6px_rgb(11_95_212/0.7)] transition hover:bg-accent-700"
            >
              <Upload className="size-4" aria-hidden />
              Import
            </Link>
          )}
        </div>
      </header>

      {roles.error && (
        <p className="rounded-md bg-rose-50 px-3 py-2 text-sm text-rose-800">
          {roles.error instanceof Error ? roles.error.message : String(roles.error)}
        </p>
      )}

      {/* Level 1 — roles. Each card is the filter and the figure at once. */}
      {!role && (
        <>
          <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Tile
              label="Punch rows"
              value={formatCount(totals.punches)}
              note="Across every role in scope"
              icon={Table2}
            />
            <Tile label="Roles" value={String(totals.roles)} note="In this date range" icon={Users} />
            <Tile
              label="Busiest hour"
              value={busiestHour && busiestHour.punches > 0 ? `${busiestHour.label}:00` : '—'}
              note={busiestHour ? `${formatCount(busiestHour.punches)} punches` : undefined}
              icon={Clock3}
            />
            <Tile
              label="Days with punches"
              value={String(totals.days)}
              note="Dates present in the data"
              icon={CalendarRange}
            />
          </section>

          {/* What the Overview page used to say, on the page that owns the
              scope. These come from get_dashboard_summary, which takes a date
              range and a department but no time-of-day window - so the note
              says that rather than letting two figures quietly disagree. */}
          <section className="card flex flex-wrap items-center gap-x-8 gap-y-4 p-4">
            <Fact label="Unique identifiers" value={formatCount(summary.data?.unique_employees)} />
            <Fact label="Departments" value={formatCount(summary.data?.departments)} />
            <Fact
              label="Contractors"
              value={formatCount(summary.data?.contractors)}
              note="CONTRACT LIST only"
            />
            <Fact
              label="Rejected rows"
              value={formatCount(summary.data?.rejected_rows)}
              note="Counted per import batch"
            />
            <Fact
              label="Last import"
              value={
                summary.data?.last_import_at
                  ? new Date(summary.data.last_import_at).toLocaleString('en-IN', {
                      dateStyle: 'medium',
                      timeStyle: 'short',
                    })
                  : '—'
              }
              note="Data freshness"
            />
            <p className="w-full text-xs text-slate-400">
              Across {formatCivilRange(range.from, range.to)}
              {department ? ` · ${department}` : ''}
              {timeActive ? ' · the time window does not apply to this row' : ''}. An identifier
              is a code in the source, not a mapped person.
            </p>
          </section>

          <h2 className="section-title">
            <span className="h-3.5 w-1 rounded-full bg-accent-600" aria-hidden />
            Roles
          </h2>

          <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {roles.isPending && <p className="text-sm text-slate-500">Loading roles…</p>}
            {roles.data?.length === 0 && (
              <p className="text-sm text-slate-500">No punches in this date range.</p>
            )}
            {roles.data?.map((r, rank) => {
              const punches = Number(r.punches)
              const share = totals.punches > 0 ? punches / totals.punches : 0
              return (
                <button
                  key={roleKey(r)}
                  type="button"
                  onClick={() => setRole(r)}
                  className="group card p-4 text-left transition hover:-translate-y-0.5 hover:shadow-[0_18px_40px_-18px_rgb(15_23_42/0.3)]"
                >
                  <div className="flex items-start justify-between gap-2">
                    <p
                      className="line-clamp-2 text-[13px] font-semibold leading-snug text-slate-900"
                      title={roleLabel(r)}
                    >
                      <span className="mr-1.5 text-accent-600">{rank + 1}.</span>
                      {roleLabel(r)}
                    </p>
                    <ChevronRight className="mt-0.5 size-4 shrink-0 text-slate-300 transition group-hover:translate-x-0.5 group-hover:text-accent-600" />
                  </div>

                  <div className="mt-2 flex items-baseline gap-1.5">
                    <span className="text-2xl font-bold leading-none text-slate-900">
                      {formatCount(punches)}
                    </span>
                    <span className="text-[11px] text-slate-500">punch rows</span>
                    {/* The share is written as well as drawn, so the bar below
                        never has to be measured to be read. */}
                    <span className="ml-auto text-[11px] font-semibold text-accent-700">
                      {(share * 100).toFixed(share < 0.1 ? 1 : 0)}%
                    </span>
                  </div>

                  <div className="mt-2 h-1 w-full overflow-hidden rounded-full bg-slate-100">
                    <div
                      className="h-full rounded-full bg-accent-600 transition-[width] duration-700"
                      style={{ width: `${Math.max(share * 100, 1.5)}%` }}
                    />
                  </div>

                  <p className="mt-2.5 text-[11px] text-slate-500">
                    {formatCount(Number(r.people))} people · {formatCount(Number(r.days))} days ·{' '}
                    {r.source_sheet}
                  </p>
                </button>
              )
            })}
          </section>

          <div className="grid gap-4 lg:grid-cols-2">
            <ChartCard
              title="Punch rows by role"
              subtitle="The same four numbers, side by side instead of in separate cards."
              empty={roleBars.length === 0 ? 'No punches in this range.' : undefined}
            >
              <ResponsiveContainer width="100%" height={220}>
                <BarChart
                  layout="vertical"
                  data={roleBars}
                  margin={{ top: 4, right: 44, left: 8, bottom: 0 }}
                >
                  <CartesianGrid horizontal={false} stroke={VIZ.grid} />
                  <XAxis type="number" allowDecimals={false} {...axisProps} />
                  <YAxis type="category" dataKey="name" width={150} {...axisProps} />
                  <Tooltip
                    {...tooltipStyle}
                    formatter={(value) =>
                      [formatCount(Number(value)), 'punch rows'] as [string, string]
                    }
                  />
                  <Bar
                    dataKey="punches"
                    fill={VIZ.series[0]}
                    radius={[0, 4, 4, 0]}
                    maxBarSize={18}
                    {...motion}
                  >
                    <LabelList
                      dataKey="punches"
                      position="right"
                      fontSize={10}
                      fill={VIZ.inkMuted}
                    />
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </ChartCard>

            <ChartCard
              title="When everyone punches"
              subtitle="Punch rows by hour of day, every role. Click an hour to narrow the page to it."
              empty={trend.data?.length === 0 ? 'No punch times in this range.' : undefined}
            >
              <ResponsiveContainer width="100%" height={220}>
                <BarChart data={hourly} margin={{ top: 16, right: 8, left: -20, bottom: 0 }}>
                  <CartesianGrid vertical={false} stroke={VIZ.grid} />
                  <XAxis dataKey="label" interval={1} {...axisProps} />
                  <YAxis allowDecimals={false} {...axisProps} />
                  <Tooltip
                    {...tooltipStyle}
                    formatter={(value) =>
                      [formatCount(Number(value)), 'punch rows'] as [string, string]
                    }
                    labelFormatter={(label) => `${String(label)}:00–${String(label)}:59`}
                  />
                  <Bar
                    dataKey="punches"
                    fill={VIZ.series[0]}
                    radius={[4, 4, 0, 0]}
                    maxBarSize={16}
                    cursor="pointer"
                    onClick={(bar) => {
                      const hour = (bar as unknown as { hour?: number })?.hour
                      if (typeof hour !== 'number') return
                      const hh = String(hour).padStart(2, '0')
                      setTimeWindow({ from: `${hh}:00`, to: `${hh}:59` })
                    }}
                    {...motionLate}
                  />
                </BarChart>
              </ResponsiveContainer>
            </ChartCard>
          </div>
        </>
      )}

      {/* Level 2 — one role. */}
      {role && !person && (
        <>
          <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Tile
              label="Punch rows"
              value={formatCount(Number(liveRole?.punches ?? 0))}
              note="Not a meal count"
              icon={Table2}
            />
            <Tile
              label="People"
              value={formatCount(Number(liveRole?.people ?? 0))}
              note="Distinct employee codes"
              icon={Users}
            />
            <Tile
              label="Busiest hour"
              value={busiestHour && busiestHour.punches > 0 ? `${busiestHour.label}:00` : '—'}
              note={busiestHour ? `${formatCount(busiestHour.punches)} punches` : undefined}
              icon={Clock3}
            />
            <Tile
              label="Punches per person"
              value={
                Number(liveRole?.people ?? 0) > 0
                  ? (Number(liveRole!.punches) / Number(liveRole!.people)).toFixed(1)
                  : '—'
              }
              note="Over the whole range"
              icon={CalendarRange}
            />
          </section>

          <div className="grid gap-4 lg:grid-cols-2">
            <ChartCard
              title="When this role punches"
              subtitle="Punch rows by hour of day, Asia/Kolkata. Click an hour to narrow the page to it."
              empty={trend.data?.length === 0 ? 'No punch times in this range.' : undefined}
            >
              <ResponsiveContainer width="100%" height={240}>
                <BarChart data={hourly} margin={{ top: 16, right: 8, left: -20, bottom: 0 }}>
                  <CartesianGrid vertical={false} stroke={VIZ.grid} />
                  <XAxis dataKey="label" interval={1} {...axisProps} />
                  <YAxis allowDecimals={false} {...axisProps} />
                  <Tooltip
                    {...tooltipStyle}
                    formatter={(value) => [formatCount(Number(value)), 'punch rows'] as [string, string]}
                    labelFormatter={(label) => `${String(label)}:00–${String(label)}:59`}
                  />
                  <Bar
                    dataKey="punches"
                    fill={VIZ.series[0]}
                    radius={[4, 4, 0, 0]}
                    maxBarSize={18}
                    cursor="pointer"
                    onClick={(bar) => {
                      // Recharts types the datum loosely; the row shape is ours.
                      const hour = (bar as unknown as { hour?: number })?.hour
                      if (typeof hour !== 'number') return
                      const hh = String(hour).padStart(2, '0')
                      setTimeWindow({ from: `${hh}:00`, to: `${hh}:59` })
                      setPerson(null)
                    }}
                    {...motion}
                  >
                    {/* Selective labels: only the peaks, never a number on every bar. */}
                    <LabelList
                      dataKey="punches"
                      position="top"
                      fontSize={10}
                      fill={VIZ.inkMuted}
                      formatter={(value: unknown) => {
                        const n = Number(value)
                        return busiestHour && n >= busiestHour.punches * 0.6 && n > 0 ? String(n) : ''
                      }}
                    />
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </ChartCard>

            <ChartCard
              title={role.source_sheet === 'CONTRACT' ? 'Where they punch' : 'Departments'}
              subtitle={
                role.source_sheet === 'CONTRACT'
                  ? 'Punch rows by Door. A Door is not a canteen until the mapping is approved.'
                  : 'Punch rows by department code. Codes are not resolved to names yet.'
              }
            >
              <ResponsiveContainer width="100%" height={240}>
                <BarChart
                  layout="vertical"
                  data={
                    role.source_sheet === 'CONTRACT'
                      ? (doors.data ?? []).map((d) => ({
                          name: d.door ?? '',
                          punches: Number(d.punches),
                        }))
                      : topDepartments
                  }
                  margin={{ top: 4, right: 36, left: 8, bottom: 0 }}
                >
                  <CartesianGrid horizontal={false} stroke={VIZ.grid} />
                  <XAxis type="number" allowDecimals={false} {...axisProps} />
                  <YAxis
                    type="category"
                    dataKey="name"
                    width={140}
                    {...axisProps}
                    tick={{ fill: VIZ.inkMuted, fontSize: 11 }}
                  />
                  <Tooltip
                    {...tooltipStyle}
                    formatter={(value) => [formatCount(Number(value)), 'punch rows'] as [string, string]}
                  />
                  <Bar
                    dataKey="punches"
                    fill={VIZ.series[0]}
                    radius={[0, 4, 4, 0]}
                    maxBarSize={16}
                    cursor={role.source_sheet === 'CONTRACT' ? undefined : 'pointer'}
                    onClick={(bar) => {
                      // Door is a location, not a department. Clicking one
                      // cannot set the department filter without lying about
                      // what was filtered, so the CONTRACT chart is read-only.
                      if (role.source_sheet === 'CONTRACT') return
                      const name = (bar as unknown as { name?: string })?.name
                      if (!name || name.startsWith('Other (') || name === 'Not recorded') return
                      setDepartment((current) => (current === name ? null : name))
                      setPerson(null)
                    }}
                    {...motionLate}
                  >
                    <LabelList
                      dataKey="punches"
                      position="right"
                      fontSize={10}
                      fill={VIZ.inkMuted}
                    />
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </ChartCard>
          </div>

          <div className="card">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 p-4">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">People in this role</h3>
                <p className="text-xs text-slate-500">
                  Select someone to see every punch they made. Clicking a bar above narrows this
                  list.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {/* A narrowing you cannot see is a narrowing you cannot undo,
                    so each chart click leaves a chip here that clears it. */}
                {timeActive && (
                  <button
                    type="button"
                    onClick={() => setTimeWindow(NO_TIME_WINDOW)}
                    className="inline-flex items-center gap-1.5 rounded-full bg-accent-50 px-2.5 py-1 text-xs font-medium text-accent-700"
                  >
                    {to12Hour(timeWindow.from)}–{to12Hour(timeWindow.to)}
                    <X className="size-3" aria-hidden />
                  </button>
                )}
                {department && (
                  <button
                    type="button"
                    onClick={() => setDepartment(null)}
                    className="inline-flex items-center gap-1.5 rounded-full bg-accent-50 px-2.5 py-1 text-xs font-medium text-accent-700"
                  >
                    {department}
                    <X className="size-3" aria-hidden />
                  </button>
                )}
                <input
                  type="search"
                  value={memberSearch}
                  placeholder="Search code or name"
                  onChange={(e) => setMemberSearch(e.target.value)}
                  className="rounded-md border border-slate-300 px-2 py-1.5 text-sm"
                />
              </div>
            </div>
            <div className="max-h-[28rem] overflow-y-auto">
              <table className="w-full text-left text-sm">
                <thead className="sticky top-0 bg-accent-600 text-xs font-semibold uppercase tracking-wide text-white">
                  <tr>
                    <th className="px-4 py-2">Code</th>
                    <th className="px-4 py-2">Name</th>
                    <th className="px-4 py-2">Department</th>
                    <th className="px-4 py-2 text-right">Punches</th>
                    <th className="px-4 py-2 text-right">Days</th>
                    <th className="px-4 py-2">First → last</th>
                    <th className="px-4 py-2"></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {members.isPending && (
                    <tr><td colSpan={7} className="px-4 py-6 text-center text-slate-500">Loading…</td></tr>
                  )}
                  {!members.isPending && filteredMembers.length === 0 && (
                    <tr><td colSpan={7} className="px-4 py-6 text-center text-slate-500">No one matches.</td></tr>
                  )}
                  {filteredMembers.map((m) => (
                    <tr
                      key={m.identifier}
                      onClick={() => setPerson(m)}
                      className="cursor-pointer hover:bg-slate-50"
                    >
                      <td className="whitespace-nowrap px-4 py-2 font-mono text-xs">{m.identifier}</td>
                      <td className="px-4 py-2">{m.employee_name ?? '—'}</td>
                      <td className="px-4 py-2 text-slate-600">{m.departments ?? '—'}</td>
                      <td className="px-4 py-2 text-right">{formatCount(Number(m.punches))}</td>
                      <td className="px-4 py-2 text-right">{formatCount(Number(m.days))}</td>
                      <td className="whitespace-nowrap px-4 py-2 font-mono text-xs text-slate-600">
                        {m.first_punch?.slice(0, 5) ?? '—'} → {m.last_punch?.slice(0, 5) ?? '—'}
                      </td>
                      <td className="px-4 py-2 text-right">
                        <ChevronRight className="inline h-4 w-4 text-slate-400" />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* The toolbar toggle is gone, but the chart's exact values are not:
              without this, a figure is reachable only by hovering it, which
              leaves out anyone not using a mouse. A native disclosure needs no
              state, stays shut, and is one keystroke away. */}
          <details className="card p-4 text-sm">
            <summary className="cursor-pointer text-xs font-medium text-slate-500 hover:text-slate-800">
              Hour distribution as numbers
            </summary>
            <div className="mt-3 overflow-x-auto">
              <table className="text-left text-xs">
                <tbody>
                  <tr className="text-slate-500">
                    {hourly.map((h) => (
                      <th key={h.hour} className="px-2 py-1 font-medium">{h.label}</th>
                    ))}
                  </tr>
                  <tr>
                    {hourly.map((h) => (
                      <td key={h.hour} className="px-2 py-1">{h.punches}</td>
                    ))}
                  </tr>
                </tbody>
              </table>
            </div>
          </details>
        </>
      )}

      {/* Level 3 — one person's timings. */}
      {role && person && (
        <>
          <button
            type="button"
            onClick={() => setPerson(null)}
            className="inline-flex items-center gap-1.5 text-sm text-slate-600 hover:text-slate-900"
          >
            <ArrowLeft className="h-4 w-4" />
            Back to {roleLabel(role)}
          </button>

          <PersonHeader
            name={person.employee_name ?? person.identifier}
            identifier={person.identifier}
            role={roleLabel(role)}
            scope={formatCivilRange(range.from, range.to)}
          />

          <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Tile
              label="Punch rows"
              value={formatCount(Number(person.punches))}
              note="Not a meal count"
              icon={Table2}
            />
            <Tile
              label="Days seen"
              value={formatCount(Number(person.days))}
              note="Days with at least one punch"
              icon={CalendarRange}
            />
            <Tile
              label="Rows per day"
              value={
                Number(person.days) > 0
                  ? (Number(person.punches) / Number(person.days)).toFixed(1)
                  : '—'
              }
              note="Average over the days seen"
              icon={Users}
            />
            <Tile
              label="Earliest / latest"
              value={`${toHHmm(person.first_punch)} – ${toHHmm(person.last_punch)}`}
              note="Clock times across the range"
              icon={Clock3}
            />
          </section>

          <ChartCard
            title="Punch timings"
            subtitle="One dot per punch, placed at its clock time. In-time only: the source records no out-time."
            empty={personPlot.length === 0 ? 'No punch times recorded for this person.' : undefined}
          >
            <ResponsiveContainer width="100%" height={Math.max(160, personDates.length * 48 + 60)}>
              <ScatterChart margin={{ top: 8, right: 24, left: 8, bottom: 8 }}>
                <CartesianGrid stroke={VIZ.grid} />
                <XAxis
                  type="number"
                  dataKey="x"
                  domain={[0, 24]}
                  ticks={[0, 3, 6, 9, 12, 15, 18, 21, 24]}
                  tickFormatter={(h: number) => `${String(h).padStart(2, '0')}:00`}
                  {...axisProps}
                />
                <YAxis
                  type="number"
                  dataKey="y"
                  domain={[-0.5, personDates.length - 0.5]}
                  ticks={personDates.map((_, i) => i)}
                  tickFormatter={(i: number) => {
                    const date = personDates[i]
                    return date ? formatCivilDMY(date) : ''
                  }}
                  width={96}
                  {...axisProps}
                />
                <ZAxis range={[90, 90]} />
                <Tooltip
                  {...tooltipStyle}
                  cursor={{ strokeDasharray: '0', stroke: VIZ.grid }}
                  formatter={(_value, _name, item) => {
                    const p = item.payload as { clock: string; where: string; date: string }
                    return [p.where ? `${p.clock} · ${p.where}` : p.clock, 'Punch']
                  }}
                  labelFormatter={(_label, items) => {
                    const p = items?.[0]?.payload as { date?: string } | undefined
                    return p?.date ? formatCivilDMY(p.date) : ''
                  }}
                />
                <Scatter data={personPlot} fill={VIZ.series[0]} {...motion}>
                  {personPlot.map((_, i) => (
                    <Cell key={i} stroke={VIZ.surface} strokeWidth={2} />
                  ))}
                </Scatter>
              </ScatterChart>
            </ResponsiveContainer>
          </ChartCard>

          <div className="card overflow-hidden">
            <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-slate-200 px-4 py-3">
              <h3 className="text-sm font-semibold text-slate-900">Every punch</h3>
              <p className="text-xs text-slate-500">
                {formatCount(personPunches.data?.length ?? 0)} rows, as imported
              </p>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-accent-600 text-xs font-semibold uppercase tracking-wide text-white">
                  <tr>
                    <th scope="col" className="px-4 py-2.5">
                      Date
                    </th>
                    <th scope="col" className="px-4 py-2.5">
                      Time
                    </th>
                    {personColumns.department && (
                      <th scope="col" className="px-4 py-2.5">
                        Department
                      </th>
                    )}
                    {personColumns.door && (
                      <th scope="col" className="px-4 py-2.5">
                        Door
                      </th>
                    )}
                  </tr>
                </thead>
                <tbody>
                  {personPunches.data?.map((p, i) => (
                    <tr key={p.id} className={i % 2 === 1 ? 'bg-slate-50/70' : undefined}>
                      <td className="px-4 py-2.5 text-slate-700">{formatCivilDMY(p.punch_date)}</td>
                      <td className="px-4 py-2.5 font-mono text-xs text-slate-900">
                        {toHHmm(p.punch_time)}
                      </td>
                      {personColumns.department && (
                        <td className="px-4 py-2.5 text-slate-700">
                          {p.department_snapshot ?? '—'}
                        </td>
                      )}
                      {personColumns.door && (
                        <td className="px-4 py-2.5 text-slate-700">{p.location_snapshot ?? '—'}</td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {personPunches.data?.length === 0 && (
              <p className="px-4 py-10 text-center text-sm text-slate-500">
                No punches for this person in the current scope.
              </p>
            )}
          </div>
        </>
      )}

    </div>
  )
}
