/**
 * One field that opens a popover and holds the whole scope: which days, and
 * optionally which hours of those days.
 *
 * Popover + Calendar, where Calendar is react-day-picker's DayPicker in
 * `mode="range"`: the two endpoints carry the range_start and range_end
 * modifiers and the tinted days between them are range_middle, so the shape of
 * the selection is visible rather than implied by two unrelated text fields.
 * The time window lives in the same popover, under the calendar, because it is
 * the same question - what am I looking at - and splitting it across two
 * controls made the filter row read as two unrelated filters.
 *
 * Dates cross this boundary as `yyyy-mm-dd` strings and nothing else. See
 * lib/civil.ts for why: a Date parsed as UTC is a day early half the world
 * over, and a punch date is a civil date, not an instant.
 *
 * The keyboard model is DayPicker's and is left intact - arrows move by day and
 * by week, PageUp and PageDown by month, Home and End along the week. The only
 * keys added here are Escape to close and Enter or Space to open.
 */

import { CalendarDays, Check } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { DayPicker, type DateRange } from 'react-day-picker'
import 'react-day-picker/style.css'

import {
  formatCivilRange,
  fromCivil,
  isTimeWindowSet,
  localeWeekStart,
  to12Hour,
  toCivil,
  type TimeWindow,
} from '@/lib/civil'

import { TimeWindowPicker } from './TimeWindowPicker'

export type CivilRange = { from: string; to: string }

const PRESETS = [
  { label: 'Last 7 days', days: 6 },
  { label: 'Last 30 days', days: 29 },
  { label: 'Last 90 days', days: 89 },
] as const

function shiftDays(days: number) {
  const date = new Date()
  date.setDate(date.getDate() - days)
  return toCivil(date)
}

export function DateRangePicker({
  value,
  onChange,
  time,
  onTimeChange,
  label = 'Showing',
}: {
  value: CivilRange
  onChange: (range: CivilRange) => void
  /** Omit both to get a date-only picker. */
  time?: TimeWindow
  onTimeChange?: (window: TimeWindow) => void
  label?: string
}) {
  const [open, setOpen] = useState(false)
  const [draft, setDraft] = useState<DateRange | undefined>()
  const wrapper = useRef<HTMLDivElement>(null)
  // The clock is read when the popover opens, never during render: a Date built
  // while rendering is a new value every pass. Held as a civil string so "after
  // today" is a string comparison and no timezone enters the question.
  const today = useRef('')

  const toggle = () => {
    today.current = toCivil(new Date())
    setOpen((v) => !v)
  }

  // One listener, only while open. Pointerdown rather than click, so the
  // popover closes on the press that started outside it.
  useEffect(() => {
    if (!open) return
    const onPointerDown = (event: PointerEvent) => {
      if (!wrapper.current?.contains(event.target as Node)) setOpen(false)
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false)
    }
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [open])

  const selected: DateRange | undefined =
    draft ?? { from: fromCivil(value.from), to: fromCivil(value.to) }

  /** A first click sets the start and leaves the range open; the second
   *  completes it. Only a complete range is reported upward, so no query runs
   *  against a half-made selection.
   *
   *  The popover stays open afterwards: the hours below are part of the same
   *  choice, and closing the moment the second day is clicked would snatch
   *  them away mid-thought. Outside click, Escape or Done closes it. */
  const handleSelect = (range: DateRange | undefined) => {
    setDraft(range)
    if (range?.from && range.to) {
      onChange({ from: toCivil(range.from), to: toCivil(range.to) })
      setDraft(undefined)
    }
  }

  const applyPreset = (days: number) => {
    onChange({ from: shiftDays(days), to: toCivil(new Date()) })
    setDraft(undefined)
  }

  return (
    <div ref={wrapper} className="relative text-sm">
      <span id="date-range-label" className="block text-xs font-medium text-slate-700">
        {label}
      </span>
      <button
        type="button"
        onClick={toggle}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-labelledby="date-range-label"
        className="mt-1 inline-flex min-w-56 items-center gap-2 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-left text-sm text-slate-900 hover:border-slate-400 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
      >
        <CalendarDays className="h-4 w-4 shrink-0 text-slate-500" />
        <span className="flex-1">
          {formatCivilRange(value.from, value.to)}
          {time && isTimeWindowSet(time) && (
            <span className="text-slate-500">
              {' · '}
              {to12Hour(time.from)}–{to12Hour(time.to)}
            </span>
          )}
        </span>
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Choose a date range"
          className="absolute left-0 top-full z-30 mt-2 rounded-xl border border-slate-200 bg-white p-3 shadow-lg"
          // The palette's slot 1, so the calendar matches the charts.
          style={
            {
              '--rdp-accent-color': '#257de0',
              '--rdp-accent-background-color': '#e8f1fc',
              '--rdp-day-width': '38px',
              '--rdp-day-height': '38px',
              '--rdp-day_button-width': '36px',
              '--rdp-day_button-height': '36px',
            } as React.CSSProperties
          }
        >
          <div className="mb-2 flex flex-wrap gap-1.5 border-b border-slate-100 pb-2">
            {PRESETS.map((preset) => (
              <button
                key={preset.label}
                type="button"
                onClick={() => applyPreset(preset.days)}
                className="rounded-md border border-slate-200 px-2 py-1 text-xs text-slate-700 hover:bg-slate-50"
              >
                {preset.label}
              </button>
            ))}
          </div>
          <DayPicker
            mode="range"
            autoFocus
            selected={selected}
            onSelect={handleSelect}
            defaultMonth={fromCivil(value.from)}
            numberOfMonths={2}
            weekStartsOn={localeWeekStart()}
            disabled={(day: Date) => toCivil(day) > today.current}
            className="[&_.rdp-month_caption]:text-sm [&_.rdp-weekday]:text-xs"
          />
          <p className="mt-1 max-w-80 text-xs text-slate-500">
            Click the first day, then the last. Arrow keys move by day, PageUp and
            PageDown by month.
          </p>

          {time && onTimeChange && (
            <div className="mt-3 border-t border-slate-100 pt-3">
              <TimeWindowPicker value={time} onChange={onTimeChange} />
            </div>
          )}

          <div className="mt-3 flex justify-end border-t border-slate-100 pt-2">
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="inline-flex items-center gap-1.5 rounded-md bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-700"
            >
              <Check className="h-3.5 w-3.5" />
              Done
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
