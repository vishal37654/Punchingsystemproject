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

import { useSyncExternalStore } from 'react'

import { useTheme } from './theme'


export const LIGHT_VIZ = {
  surface: '#ffffff',
  plane: '#f9f9f9',
  grid: '#e7e7e7',
  ink: '#191919',
  inkMuted: '#666666',
  /** Fixed order. Take slots from the front; do not reorder or cycle.
   *  Slot 1 is the interface accent, so a chart mark and a button agree.
   *  Re-validated after the swap: lightness band, chroma floor, CVD separation
   *  (worst adjacent dE 12.6 deutan) and the normal-vision floor all pass. */
  series: ['#0b5fd4', '#f47230', '#00b894'],
}

/** Dark is a SELECTED theme, never an inversion of the light one.
 *
 *  The series was re-validated with the palette script against the dark card
 *  colour (#141d31) rather than assumed to survive the move: lightness band,
 *  chroma floor, CVD separation (worst adjacent dE 12.2 protan) and contrast
 *  all pass. The light-mode hues fail the dark lightness band outright, which
 *  is exactly why a flip is not good enough. */
export const DARK_VIZ: typeof LIGHT_VIZ = {
  surface: '#141d31',
  plane: '#0f1729',
  grid: '#2a3a5e',
  ink: '#e2e8f0',
  inkMuted: '#94a3b8',
  series: ['#5b9af5', '#e8792a', '#12a98f'],
}

export type VizTokens = typeof LIGHT_VIZ

/** The light tokens, for the few places that are light whatever the theme. */
export const VIZ = LIGHT_VIZ

export function vizFor(theme: 'light' | 'dark'): VizTokens {
  return theme === 'dark' ? DARK_VIZ : LIGHT_VIZ
}

/** Recharts takes colours as props, so the chart has to be told the theme. */
export function useViz(): VizTokens {
  return vizFor(useTheme())
}

export function axisPropsFor(viz: VizTokens) {
  return {
    stroke: viz.grid,
    tick: { fill: viz.inkMuted, fontSize: 11 },
    tickLine: false,
  } as const
}

export function tooltipPropsFor(viz: VizTokens) {
  return {
    contentStyle: {
      borderRadius: 8,
      border: `1px solid ${viz.grid}`,
      background: viz.surface,
      color: viz.ink,
      fontSize: 12,
      boxShadow: '0 4px 12px rgb(0 0 0 / 0.18)',
    },
    cursor: { fill: `${viz.series[0]}14` },
  } as const
}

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

/** True when the reader has asked the system for less motion. */
function usePrefersReducedMotion() {
  return useSyncExternalStore(
    (listener) => {
      const media = window.matchMedia?.('(prefers-reduced-motion: reduce)')
      media?.addEventListener('change', listener)
      return () => media?.removeEventListener('change', listener)
    },
    () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false,
    () => false,
  )
}

/**
 * Chart entrance animation.
 *
 * Marks grow in rather than appearing finished, which shows the reader where
 * the baseline is and which way the scale runs. `begin` staggers a second
 * chart behind the first so a screenful does not all move at once.
 *
 * Switched off entirely under prefers-reduced-motion. Motion is decoration
 * here - every value is readable the instant it lands - so honouring the
 * setting costs the chart nothing.
 */
export function useChartMotion(begin = 0) {
  const still = usePrefersReducedMotion()
  return {
    isAnimationActive: !still,
    animationBegin: still ? 0 : begin,
    animationDuration: still ? 0 : 900,
    animationEasing: 'ease-out',
  } as const
}
