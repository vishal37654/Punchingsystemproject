/**
 * Light/dark as a switch rather than a button.
 *
 * A switch states which way it is set; a button that says "Dark mode" never
 * reveals whether that is what you have or what you would get. Built on a real
 * checkbox so it reports its state to assistive software and takes Space from
 * the keyboard without any of that being re-implemented.
 */

import { Moon, Sun } from 'lucide-react'

import { setTheme, useTheme } from '@/lib/theme'
import { cn } from '@/lib/utils'

export function ThemeSwitch() {
  const theme = useTheme()
  const dark = theme === 'dark'

  return (
    <label
      className="inline-flex cursor-pointer items-center gap-2"
      title={`Switch to ${dark ? 'light' : 'dark'} mode`}
    >
      <span className="sr-only">Dark mode</span>
      <input
        type="checkbox"
        role="switch"
        checked={dark}
        onChange={(e) => setTheme(e.target.checked ? 'dark' : 'light')}
        className="peer sr-only"
      />
      <span
        aria-hidden
        className={cn(
          'relative flex h-7 w-12 items-center rounded-full px-1 transition-colors',
          // On the bar, not on a card: the off state is the bar showing
          // through rather than a light grey that would glare.
          dark ? 'bg-accent-500' : 'bg-white/25',
          'peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-white',
        )}
      >
        <span
          className={cn(
            // An explicit white: bg-white is remapped to a dark surface in
            // dark mode, and the thumb has to stay the light object.
            'grid size-5 place-items-center rounded-full bg-[#ffffff] shadow transition-transform',
            dark ? 'translate-x-5' : 'translate-x-0',
          )}
        >
          {dark ? (
            <Moon className="size-3 text-accent-700" />
          ) : (
            <Sun className="size-3 text-amber-500" />
          )}
        </span>
      </span>
    </label>
  )
}
