/**
 * Civil dates and clock times, as strings.
 *
 * A punch has a date and a time, not an instant. `2026-12-09` is the ninth of
 * December wherever you read it, and the database column is `date`, not
 * `timestamptz`. The moment such a value goes through `new Date('2026-12-09')`
 * it is parsed as UTC midnight and comes back a day earlier for everyone west
 * of Greenwich - the classic off-by-one. So the wire format here is always the
 * string, and a `Date` exists only for as long as the calendar needs one.
 *
 * Times are stored 24-hour `HH:mm` and displayed 12-hour. One representation
 * to compare and send, another to read.
 */

/** `Date` (local midnight) -> `yyyy-mm-dd`. Never `toISOString`: that shifts. */
export function toCivil(date: Date): string {
  const y = date.getFullYear()
  const m = String(date.getMonth() + 1).padStart(2, '0')
  const d = String(date.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

/** `yyyy-mm-dd` -> `Date` at local midnight, or undefined if it is not one. */
export function fromCivil(value: string | null | undefined): Date | undefined {
  if (!value) return undefined
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value)
  if (!match) return undefined
  const [, y, m, d] = match
  const date = new Date(Number(y), Number(m) - 1, Number(d))
  // Rejects 2026-02-31, which the constructor would roll forward to March.
  return toCivil(date) === value ? date : undefined
}

const CIVIL_FORMAT = new Intl.DateTimeFormat(undefined, {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
})

/** `2026-12-09` -> `9 Dec 2026`, in the reader's locale. */
export function formatCivil(value: string): string {
  const date = fromCivil(value)
  return date ? CIVIL_FORMAT.format(date) : value
}

/** The year is said once when both ends share it: `9 Dec – 10 Dec 2026`. */
export function formatCivilRange(from: string, to: string): string {
  if (from === to) return formatCivil(from)
  const start = fromCivil(from)
  const end = fromCivil(to)
  if (!start || !end) return `${from} – ${to}`
  const sameYear = start.getFullYear() === end.getFullYear()
  const head = sameYear
    ? new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short' }).format(start)
    : CIVIL_FORMAT.format(start)
  return `${head} – ${CIVIL_FORMAT.format(end)}`
}

/** `2026-12-10` -> `10/12/2026`. Day first, as the rest of the product writes
 *  dates; the slashes are display only and never parsed back. */
export function formatCivilDMY(value: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value)
  return match ? `${match[3]}/${match[2]}/${match[1]}` : value
}

/** The locale's first day of the week as react-day-picker counts it, 0 = Sunday.
 *  `Intl` counts 1 = Monday to 7 = Sunday. India starts on Monday, and so does
 *  the fallback, rather than assuming the American week. */
export function localeWeekStart(): 0 | 1 | 2 | 3 | 4 | 5 | 6 {
  try {
    const locale = new Intl.Locale(navigator.language) as Intl.Locale & {
      getWeekInfo?: () => { firstDay: number }
    }
    const first = locale.getWeekInfo?.().firstDay
    if (typeof first === 'number') return (first === 7 ? 0 : first) as 0 | 1 | 2 | 3 | 4 | 5 | 6
  } catch {
    // Older engines have no getWeekInfo; the fallback below is the answer.
  }
  return 1
}

/** 24-hour `HH:mm` -> `6:30 am`. Display only; never send this back. */
export function to12Hour(value: string): string {
  const match = /^(\d{1,2}):(\d{2})/.exec(value)
  if (!match) return value
  const hour = Number(match[1])
  const minute = match[2]
  const suffix = hour < 12 ? 'am' : 'pm'
  const shown = hour % 12 === 0 ? 12 : hour % 12
  return `${shown}:${minute} ${suffix}`
}

/** `14:35:00` or `14:35` -> `14:35`, so a `time` column round-trips an input. */
export function toHHmm(value: string | null | undefined): string {
  if (!value) return ''
  const match = /^(\d{2}):(\d{2})/.exec(value)
  return match ? `${match[1]}:${match[2]}` : ''
}

/** A time-of-day window, 24-hour `HH:mm` at both ends. Empty means no filter. */
export type TimeWindow = { from: string; to: string }

export const NO_TIME_WINDOW: TimeWindow = { from: '', to: '' }

/** Both ends or nothing. One bound alone is not a window, and the RPCs read a
 *  null bound as "no time filter" rather than guessing the other end. */
export function isTimeWindowSet(window: TimeWindow) {
  return Boolean(window.from && window.to)
}
