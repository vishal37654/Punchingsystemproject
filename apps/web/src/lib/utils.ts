import { type ClassValue, clsx } from 'clsx'
import { twMerge } from 'tailwind-merge'

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

export const APP_TIMEZONE = import.meta.env.VITE_APP_TIMEZONE ?? 'Asia/Kolkata'

/** Formats a count for KPI display. Returns an em dash for unknown values so the
 *  UI never shows a misleading zero (PRD 5.6 interpretation safeguards). */
export function formatCount(value: number | null | undefined) {
  return value === null || value === undefined ? '—' : new Intl.NumberFormat('en-IN').format(value)
}
