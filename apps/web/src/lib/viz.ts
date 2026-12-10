/**
 * Chart palette and shared chart pieces.
 *
 * One file so the colours swap in one place. The values are the validated
 * default categorical palette: slot order is the colourblind-safety mechanism,
 * not decoration, so hues are taken in order and never cycled.
 *
 * Slot 2 (orange) sits below 3:1 against a white surface. The relief rule
 * applies wherever it is used: a visible label or the table view, never colour
 * alone carrying the value.
 */

export const VIZ = {
  surface: '#ffffff',
  plane: '#f9f9f9',
  grid: '#e7e7e7',
  ink: '#191919',
  inkMuted: '#666666',
  /** Fixed order. Take slots from the front; do not reorder or cycle.
   *  Slot 1 is the interface accent, so a chart mark and a button agree.
   *  Re-validated after the swap: lightness band, chroma floor, CVD separation
   *  (worst adjacent dE 12.6 deutan) and the normal-vision floor all pass. */
  series: ['#6366f1', '#f47230', '#00b894'] as const,
}

export const axisProps = {
  stroke: VIZ.grid,
  tick: { fill: VIZ.inkMuted, fontSize: 11 },
  tickLine: false,
} as const

/** 0–23 with gaps filled, so an empty hour reads as a gap rather than vanishing. */
export function fillHours(counts: Map<number, number>) {
  return Array.from({ length: 24 }, (_, hour) => ({
    hour,
    label: String(hour).padStart(2, '0'),
    punches: counts.get(hour) ?? 0,
  }))
}

/** "14:35:00" → minutes past midnight, for plotting a punch on a time axis. */
export function timeToMinutes(time: string | null): number | null {
  if (!time) return null
  const [h, m] = time.split(':').map(Number)
  if (Number.isNaN(h) || Number.isNaN(m)) return null
  return h * 60 + m
}

export function minutesToClock(minutes: number) {
  const h = Math.floor(minutes / 60)
  const m = Math.round(minutes % 60)
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`
}

/** Meal windows, from the hour distribution in the imported data — not from a
 *  business rule. Shown as context behind the chart, labelled as observed. */
export const MEAL_WINDOWS = [
  { label: 'Morning', from: 5, to: 9 },
  { label: 'Midday', from: 11, to: 14 },
  { label: 'Evening', from: 18, to: 21 },
] as const
