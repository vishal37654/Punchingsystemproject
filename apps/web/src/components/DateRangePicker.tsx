/**
 * One field that holds the whole scope: which days, and optionally which hours
 * of those days.
 *
 * Popover + Calendar, where Calendar is react-day-picker's DayPicker in
 * `mode="range"`. The endpoints carry the range_start and range_end modifiers
 * and the tinted days between them are range_middle, so the selection has a
 * visible shape instead of being implied by two unrelated text fields. Month
 * and year are dropdowns with arrows either side, two months at a time.
 *
 * Choices are a DRAFT until Apply. Cancel drops them. Nothing re-queries while
 * a half-made range is on screen, and a mis-click costs nothing.
 *
 * The draft IS what DayPicker has selected - one piece of state, not two. An
 * earlier version kept a committed draft and fell back to it whenever DayPicker
 * reported no selection, which made clearing impossible: clicking the selected
 * day deselected it, the fallback put it straight back, and the day appeared
 * stuck. A single source of truth has no such disagreement to resolve.
 *
 * A click on a COMPLETE range starts a new one. Left alone, DayPicker drags the
 * nearer end of the existing range to the clicked day, so once two ends are set
 * there is no way to begin again - which is the other half of why the first day
 * felt stuck. Every range picker people have used works the other way: click,
 * click, done.
 *
 * Dates cross every boundary as `yyyy-mm-dd` strings; see lib/civil.ts for why
 * a Date parsed as UTC is a day early for half the world. Display is
 * `dd/mm/yyyy`, and that string is never parsed back.
 *
 * The keyboard model is DayPicker's and is left intact - arrows move by day and
 * week, PageUp and PageDown by month, Home and End along the week. The keys
 * added here are Escape to cancel and Enter on the trigger to open.
 */

import { CalendarDays, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { DayPicker, type DateRange } from 'react-day-picker'
import 'react-day-picker/style.css'

import {
  formatCivilDMY,
  fromCivil,
  isTimeWindowSet,
  localeWeekStart,
  to12Hour,
  toCivil,
  type TimeWindow,
} from '@/lib/civil'

import { TimeWindowPicker } from './TimeWindowPicker'

export type CivilRange = { from: string; to: string }

/** Each preset answers with a civil range, computed when it is clicked so a tab
 *  left open overnight does not hand back yesterday's idea of "today". */
const PRESETS: { label: string; range: () => CivilRange }[] = [
  { label: 'Today', range: () => ({ from: toCivil(new Date()), to: toCivil(new Date()) }) },
  {
    label: 'Yesterday',
    range: () => {
      const d = new Date()
      d.setDate(d.getDate() - 1)
      return { from: toCivil(d), to: toCivil(d) }
    },
  },
  { label: 'Last 7 Days', range: () => lastDays(6) },
  { label: 'Last 30 Days', range: () => lastDays(29) },
  {
    label: 'This Month',
    range: () => {
      const now = new Date()
      return { from: toCivil(new Date(now.getFullYear(), now.getMonth(), 1)), to: toCivil(now) }
    },
  },
  {
    label: 'Last Month',
    range: () => {
      const now = new Date()
      return {
        from: toCivil(new Date(now.getFullYear(), now.getMonth() - 1, 1)),
        // Day 0 of this month is the last day of the previous one.
        to: toCivil(new Date(now.getFullYear(), now.getMonth(), 0)),
      }
    },
  },
]

function lastDays(back: number): CivilRange {
  const start = new Date()
  start.setDate(start.getDate() - back)
  return { from: toCivil(start), to: toCivil(new Date()) }
}

export function DateRangePicker({
  value,
  onChange,
  time,
  onTimeChange,
}: {
  value: CivilRange
  onChange: (range: CivilRange) => void
  /** Omit both to get a date-only picker. */
  time?: TimeWindow
  onTimeChange?: (window: TimeWindow) => void
}) {
  const [open, setOpen] = useState(false)
  const [draft, setDraft] = useState<DateRange | undefined>()
  const [draftTime, setDraftTime] = useState<TimeWindow | undefined>(time)
  const wrapper = useRef<HTMLDivElement>(null)
  // The clock is read when the popover opens, never during render: a Date built
  // while rendering is a new value every pass. Held as a civil string, so "after
  // today" is a string comparison and no timezone enters the question.
  const today = useRef('')
  // The dropdowns' bounds, fixed when the popover opens for the same reason:
  // no clock reads during render.
  const [bounds, setBounds] = useState<{ start: Date; end: Date } | null>(null)

  const close = () => setOpen(false)

  const openPopover = () => {
    const now = new Date()
    today.current = toCivil(now)
    setBounds({ start: new Date(2020, 0), end: new Date(now.getFullYear() + 1, 11) })
    setDraft({ from: fromCivil(value.from), to: fromCivil(value.to) })
    setDraftTime(time)
    setOpen(true)
  }

  /** Only a complete range can be applied; until then Apply is disabled rather
   *  than guessing the missing end. */
  const complete = Boolean(draft?.from && draft.to)

  const apply = () => {
    if (!draft?.from || !draft.to) return
    onChange({ from: toCivil(draft.from), to: toCivil(draft.to) })
    if (draftTime && onTimeChange) onTimeChange(draftTime)
    close()
  }

  // One listener, only while open. Pointerdown rather than click, so the
  // popover closes on the press that started outside it. Closing this way is a
  // cancel: nothing is applied that Apply did not apply.
  useEffect(() => {
    if (!open) return
    const onPointerDown = (event: PointerEvent) => {
      if (!wrapper.current?.contains(event.target as Node)) close()
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') close()
    }
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [open])

  const timeSet = time && isTimeWindowSet(time)

  /** With both ends set, the next click begins a fresh range at that day
   *  rather than stretching the old one. */
  const handleSelect = (next: DateRange | undefined, clicked: Date) => {
    setDraft(draft?.from && draft.to ? { from: clicked, to: undefined } : next)
  }

  /** What the footer says the draft is, including the half-made state. */
  const draftLabel = (end: 'from' | 'to') => {
    const date = draft?.[end]
    return date ? formatCivilDMY(toCivil(date)) : '…'
  }

  return (
    <div ref={wrapper} className="relative text-sm">
      {/* Trigger: the current scope, and a clear that resets it to today. */}
      <div className="inline-flex items-center gap-2 rounded-xl bg-white px-3 py-2 shadow-[0_1px_2px_rgb(15_23_42/0.04),0_6px_18px_-10px_rgb(15_23_42/0.25)]">
        <button
          type="button"
          onClick={() => (open ? close() : openPopover())}
          aria-haspopup="dialog"
          aria-expanded={open}
          className="inline-flex items-center gap-2 text-sm text-slate-700"
        >
          <CalendarDays className="size-4 shrink-0 text-accent-500" aria-hidden />
          <span>
            {formatCivilDMY(value.from)} <span className="text-slate-400">→</span>{' '}
            {formatCivilDMY(value.to)}
          </span>
          {timeSet && (
            <span className="rounded-md bg-accent-50 px-1.5 py-0.5 text-xs font-medium text-accent-700">
              {to12Hour(time.from)}–{to12Hour(time.to)}
            </span>
          )}
        </button>
        <button
          type="button"
          aria-label="Reset to today"
          onClick={() => {
            onChange(PRESETS[0].range())
            onTimeChange?.({ from: '', to: '' })
            close()
          }}
          className="rounded-md p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
        >
          <X className="size-4" aria-hidden />
        </button>
      </div>

      {open && (
        <div
          role="dialog"
          aria-label="Choose a date range"
          className="absolute right-0 z-30 mt-2 w-max max-w-[calc(100vw-2rem)] overflow-hidden rounded-2xl bg-white shadow-[0_24px_60px_-20px_rgb(15_23_42/0.35)]"
          style={
            {
              // The interface accent, which is also chart slot 1.
              '--rdp-accent-color': '#6366f1',
              '--rdp-accent-background-color': '#eef0ff',
              '--rdp-day-width': '34px',
              '--rdp-day-height': '34px',
              '--rdp-day_button-width': '32px',
              '--rdp-day_button-height': '32px',
              '--rdp-range_start-color': '#ffffff',
              '--rdp-range_end-color': '#ffffff',
            } as React.CSSProperties
          }
        >
          <div className="flex">
            <div className="w-36 shrink-0 bg-slate-50 py-3">
              {PRESETS.map((preset) => (
                <button
                  key={preset.label}
                  type="button"
                  onClick={() => {
                    const next = preset.range()
                    setDraft({ from: fromCivil(next.from), to: fromCivil(next.to) })
                  }}
                  className="block w-full px-4 py-2 text-left text-sm text-slate-600 hover:bg-white hover:text-accent-700"
                >
                  {preset.label}
                </button>
              ))}
            </div>

            <div className="p-3">
              <DayPicker
                mode="range"
                autoFocus
                selected={draft}
                onSelect={handleSelect}
                defaultMonth={draft?.from ?? fromCivil(value.from)}
                numberOfMonths={2}
                captionLayout="dropdown"
                navLayout="around"
                startMonth={bounds?.start}
                endMonth={bounds?.end}
                weekStartsOn={localeWeekStart()}
                disabled={(day: Date) => toCivil(day) > today.current}
                className="[&_.rdp-dropdown]:text-sm [&_.rdp-month_caption]:text-sm [&_.rdp-months]:flex-nowrap [&_.rdp-weekday]:text-xs [&_.rdp-weekday]:font-medium [&_.rdp-weekday]:text-slate-400"
              />
            </div>
          </div>

          {time && onTimeChange && draftTime && (
            <div className="border-t border-slate-100 px-4 py-3">
              <TimeWindowPicker value={draftTime} onChange={setDraftTime} />
            </div>
          )}

          <div className="flex items-center justify-between gap-4 border-t border-slate-100 px-4 py-3">
            <p className="text-sm text-slate-500">
              {draftLabel('from')} <span className="text-slate-400">→</span> {draftLabel('to')}
            </p>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={close}
                className="rounded-lg border border-slate-200 px-4 py-1.5 text-sm text-slate-600 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={apply}
                disabled={!complete}
                className="rounded-lg bg-accent-600 px-4 py-1.5 text-sm font-medium text-white hover:bg-accent-700 disabled:cursor-not-allowed disabled:opacity-50"
              >
                Apply
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
