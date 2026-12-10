/**
 * The shell: dark rail, light workspace.
 *
 * The sidebar is the only dark surface in the app, which is what lets a single
 * flame-coloured pill say "you are here" without competing with anything. The
 * workspace is a soft slate wash so white cards read as lifted; nothing in the
 * content area draws a hard border.
 *
 * Menu visibility is cosmetic. Every item is filtered by a permission, but the
 * database enforces access through RLS - hiding a link is a courtesy, not a
 * control.
 */

import { LogOut, Menu, Moon, Sun, X } from 'lucide-react'
import { useState } from 'react'
import { NavLink, Outlet } from 'react-router-dom'

import { Logo } from '@/components/Logo'
import { useAuth } from '@/features/auth/AuthProvider'
import { setTheme, useTheme } from '@/lib/theme'
import { cn } from '@/lib/utils'
import { NAV_ITEMS, type NavItem } from './navigation'

function navClass({ isActive }: { isActive: boolean }) {
  return cn(
    'flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm transition',
    isActive
      ? 'bg-flame-500 font-semibold text-white shadow-[0_6px_16px_-6px_rgb(249_115_22/0.8)]'
      : 'text-slate-300 hover:bg-navy-700 hover:text-white',
  )
}

function NavItems({ items, onNavigate }: { items: NavItem[]; onNavigate?: () => void }) {
  return (
    <>
      {items.map((item) => {
        const Icon = item.icon
        return (
          <NavLink
            key={item.path}
            to={item.path}
            end={item.path === '/'}
            onClick={onNavigate}
            className={navClass}
          >
            {Icon && <Icon className="size-4 shrink-0" aria-hidden />}
            {item.label}
          </NavLink>
        )
      })}
    </>
  )
}

/** A switch, labelled by what it will do, not by what is on. The icon alone
 *  is ambiguous in both states; the title and the accessible name say it. */
function ThemeToggle({ className }: { className?: string }) {
  const theme = useTheme()
  const next = theme === 'dark' ? 'light' : 'dark'
  return (
    <button
      type="button"
      onClick={() => setTheme(next)}
      title={`Switch to ${next} mode`}
      aria-label={`Switch to ${next} mode`}
      className={cn(
        'inline-flex items-center gap-2 rounded-xl px-2.5 py-1.5 text-xs transition',
        className,
      )}
    >
      {theme === 'dark' ? (
        <Sun className="size-4" aria-hidden />
      ) : (
        <Moon className="size-4" aria-hidden />
      )}
      <span className="capitalize">{next} mode</span>
    </button>
  )
}

function Wordmark() {
  return (
    <div className="flex items-baseline gap-2">
      <span className="text-base font-extrabold tracking-tight text-flame-500">CANTEEN</span>
      <span className="text-sm font-semibold text-white">Punching</span>
    </div>
  )
}

/** On the dark rail the supplied artwork sits on a white plate rather than
 *  being recoloured: a logo is not ours to invert. */
function Brand() {
  return (
    <div className="flex items-center gap-2">
      <Logo
        wordmark={<Wordmark />}
        // An explicit white, not the bg-white utility: that one is remapped to
        // a dark surface in dark mode, and the plate exists so the artwork is
        // never asked to sit on - or be inverted for - a dark background.
        className="h-7 max-w-36 rounded-md bg-[#ffffff] px-2 py-1"
      />
      <span className="rounded-md bg-accent-600 px-1.5 py-0.5 text-[10px] font-bold text-white">
        V1
      </span>
    </div>
  )
}

export function AppShell() {
  const { permissions, profile, signOut } = useAuth()
  const [drawerOpen, setDrawerOpen] = useState(false)

  const visible = NAV_ITEMS.filter((item) => permissions.has(item.permission))
  const primary = visible.filter((item) => item.primary).slice(0, 4)

  return (
    <div className="min-h-dvh bg-shell lg:grid lg:grid-cols-[16.5rem_1fr]">
      {/* Desktop rail */}
      <aside className="hidden bg-navy-900 lg:flex lg:flex-col">
        <div className="px-5 py-5">
          <Brand />
          <p className="mt-2 text-sm font-semibold text-white">Canteen Punching</p>
          <p className="text-xs text-slate-400">Punch analytics</p>
        </div>
        <nav aria-label="Main" className="flex-1 space-y-1.5 px-3">
          <NavItems items={visible} />
        </nav>
        <div className="space-y-2 border-t border-navy-700 px-3 py-4">
          <ThemeToggle className="w-full text-slate-300 hover:bg-navy-700 hover:text-white" />
          <div className="px-2">
            <p className="truncate text-xs font-medium text-slate-200">
              {profile?.display_name ?? 'Signed in'}
            </p>
            <button
              type="button"
              onClick={signOut}
              className="mt-1.5 inline-flex items-center gap-1.5 text-xs text-slate-400 hover:text-white"
            >
              <LogOut className="size-3.5" aria-hidden />
              Sign out
            </button>
          </div>
        </div>
      </aside>

      <div className="flex min-h-dvh flex-col">
        {/* Mobile top bar */}
        <header className="flex items-center justify-between bg-navy-900 px-4 py-3 lg:hidden">
          <button
            type="button"
            aria-label="Open navigation"
            aria-expanded={drawerOpen}
            onClick={() => setDrawerOpen(true)}
            className="rounded-lg p-2 text-slate-200 hover:bg-navy-700"
          >
            <Menu className="size-5" aria-hidden />
          </button>
          <Brand />
          <div className="flex items-center gap-1">
            <ThemeToggle className="text-slate-300 [&_span]:hidden" />
            <button type="button" onClick={signOut} className="text-xs text-slate-300">
              Sign out
            </button>
          </div>
        </header>

        {drawerOpen && (
          <div className="fixed inset-0 z-40 lg:hidden">
            <div
              className="absolute inset-0 bg-slate-900/50"
              onClick={() => setDrawerOpen(false)}
              aria-hidden
            />
            <nav
              aria-label="Main"
              className="absolute inset-y-0 left-0 w-72 space-y-1.5 overflow-y-auto bg-navy-900 p-3 shadow-xl"
            >
              <button
                type="button"
                aria-label="Close navigation"
                onClick={() => setDrawerOpen(false)}
                className="mb-2 rounded-lg p-2 text-slate-200 hover:bg-navy-700"
              >
                <X className="size-5" aria-hidden />
              </button>
              <NavItems items={visible} onNavigate={() => setDrawerOpen(false)} />
            </nav>
          </div>
        )}

        <main className="flex-1 px-4 py-6 pb-24 lg:px-8 lg:pb-8">
          <Outlet />
        </main>

        {/* Mobile bottom navigation */}
        <nav
          aria-label="Primary"
          className="fixed inset-x-0 bottom-0 z-30 grid grid-flow-col border-t border-slate-200 bg-white lg:hidden"
        >
          {primary.map((item) => {
            const Icon = item.icon
            return (
              <NavLink
                key={item.path}
                to={item.path}
                end={item.path === '/'}
                className={({ isActive }) =>
                  cn(
                    'flex flex-col items-center gap-0.5 px-2 py-2.5 text-center text-[11px]',
                    isActive ? 'font-semibold text-flame-600' : 'text-slate-600',
                  )
                }
              >
                {Icon && <Icon className="size-4" aria-hidden />}
                {item.label.replace(' Analytics', '').replace(' Workbook', '')}
              </NavLink>
            )
          })}
        </nav>
      </div>
    </div>
  )
}
