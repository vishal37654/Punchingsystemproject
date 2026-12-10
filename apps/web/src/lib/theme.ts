/**
 * Light or dark, chosen and remembered.
 *
 * Dark mode here is a SELECTED theme, not an inverted one. The dark surfaces,
 * the text inks and the chart series are each picked for a dark background and
 * validated against it; nothing is flipped programmatically, because an
 * automatic flip produces colours nobody checked.
 *
 * The class is applied to <html> by a tiny script in index.html before the
 * first paint, so a dark user never sees a white flash while React boots. This
 * module is the same decision expressed again for the running app.
 */

import { useSyncExternalStore } from 'react'

export type Theme = 'light' | 'dark'

const KEY = 'canteen.theme'

const listeners = new Set<() => void>()

function systemPrefersDark() {
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? false
}

function stored(): Theme | null {
  try {
    const value = localStorage.getItem(KEY)
    return value === 'light' || value === 'dark' ? value : null
  } catch {
    // Private browsing can refuse storage. The system preference still works.
    return null
  }
}

/** The system preference is the default; an explicit choice overrides it. */
export function currentTheme(): Theme {
  return stored() ?? (systemPrefersDark() ? 'dark' : 'light')
}

export function applyTheme(theme: Theme) {
  document.documentElement.classList.toggle('dark', theme === 'dark')
  document.documentElement.style.colorScheme = theme
}

export function setTheme(theme: Theme) {
  try {
    localStorage.setItem(KEY, theme)
  } catch {
    // Not persisted, still applied for this session.
  }
  applyTheme(theme)
  for (const listener of listeners) listener()
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  const media = window.matchMedia?.('(prefers-color-scheme: dark)')
  // Follow the system only while no explicit choice has been made.
  const onSystemChange = () => {
    if (!stored()) {
      applyTheme(currentTheme())
      listener()
    }
  }
  media?.addEventListener('change', onSystemChange)
  return () => {
    listeners.delete(listener)
    media?.removeEventListener('change', onSystemChange)
  }
}

export function useTheme() {
  return useSyncExternalStore(subscribe, currentTheme, () => 'light' as Theme)
}
