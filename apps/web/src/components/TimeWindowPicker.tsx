/**
 * A time-of-day window: from and to, as two time fields.
 *
 * The platform already ships the right control. `<input type="time">` renders
 * as hour, minute and AM/PM segments that arrow keys step through, honours the
 * reader's 12- or 24-hour preference for display, and always hands back a
 * 24-hour `HH:mm` string. That is exactly the split control the web pattern
 * calls for, with a native keyboard model and no dependency, so it is used as
 * it stands. (The wheel on iOS and the clock dial on Android are the same
 * element rendered by those platforms; this app is a web PWA, so the web form
 * is the one that applies.)
 *
 * Stored and sent 24-hour. Shown 12-hour in the summary line, where it has to
 * be read at a glance.
 */

import { Clock, X } from 'lucide-react'

import { NO_TIME_WINDOW, isTimeWindowSet, to12Hour, type TimeWindow } from '@/lib/civil'
import { MEAL_WINDOWS } from '@/lib/viz'

const pad = (hour: number) => `${String(hour).padStart(2, '0')}:00`

export function TimeWindowPicker({
  value,
  onChange,
  label = 'Time of day',
}: {
  value: TimeWindow
  onChange: (window: TimeWindow) => void
  label?: string
}) {
  const active = isTimeWindowSet(value)
  const wraps = active && value.from > value.to
  const halfSet = Boolean(value.from) !== Boolean(value.to)

  const field = (which: 'from' | 'to', text: string) => (
    <label className="text-xs text-slate-600">
      <span className="sr-only">{text}</span>
      <input
        type="time"
        value={value[which]}
        aria-label={text}
        onChange={(e) => onChange({ ...value, [which]: e.target.value })}
        className="rounded-md border border-slate-300 px-2 py-1.5 text-sm text-slate-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
      />
    </label>
  )

  return (
    <div className="text-sm">
      <span className="block text-xs font-medium text-slate-700">{label}</span>
      <div className="mt-1 flex flex-wrap items-center gap-1.5">
        <Clock className="h-4 w-4 text-slate-500" />
        {field('from', 'Time window start')}
        <span className="text-xs text-slate-500">to</span>
        {field('to', 'Time window end')}

        {MEAL_WINDOWS.map((meal) => (
          <button
            key={meal.label}
            type="button"
            onClick={() => onChange({ from: pad(meal.from), to: pad(meal.to) })}
            className="rounded-md border border-slate-200 px-2 py-1 text-xs text-slate-700 hover:bg-slate-50"
          >
            {meal.label}
          </button>
        ))}

        {(active || halfSet) && (
          <button
            type="button"
            onClick={() => onChange(NO_TIME_WINDOW)}
            className="inline-flex items-center gap-1 rounded-md px-1.5 py-1 text-xs text-slate-600 hover:bg-slate-100"
          >
            <X className="h-3.5 w-3.5" />
            Clear
          </button>
        )}
      </div>

      <p className="mt-1 text-xs text-slate-500">
        {halfSet
          ? 'Set both ends to apply the time filter.'
          : active
            ? `${to12Hour(value.from)} to ${to12Hour(value.to)}${
                wraps ? ', crossing midnight' : ''
              }. Rows with no recorded time are left out.`
            : 'All hours. Preset windows come from the hour distribution in the data, not a rule.'}
      </p>
    </div>
  )
}
