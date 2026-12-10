/**
 * The shell: white rail, soft workspace.
 *
 * The rail carries the customer's logo at the top left, on white, the way their
 * own site presents it - artwork is never asked to sit on a colour it was not
 * drawn for. The current page is a solid accent pill, everything else is quiet,
 * so one blue says "you are here" without competing with anything.
 *
 * The workspace is a soft slate wash so white cards read as lifted; nothing in
 * the content area draws a hard border.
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
    'flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition',
    isActive
      ? 'bg-accent-600 text-white shadow-[0_6px_16px_-6px_rgb(11_95_212/0.7)]'
      : 'text-slate-600 hover:bg-accent-50 hover:text-accent-700',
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
  return <span className="text-base font-extrabold tracking-tight text-accent-600">CANTEEN</span>
}

/** The plate is an explicit white, not the bg-white utility: that one is
 *  remapped to a dark surface in dark mode, and the plate is here so the
 *  artwork is never asked to sit on - or be inverted for - a dark background.
 *  A logo is not ours to recolour. */
function Brand({ compact }: { compact?: boolean }) {
  return (
    <Logo
      className={cn('max-w-44 rounded-md bg-[#ffffff] p-1', compact ? 'h-7' : 'h-9')}
      wordmark={<Wordmark />}
    />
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
      <aside className="hidden border-r border-slate-200 bg-white lg:sticky lg:top-0 lg:flex lg:h-dvh lg:flex-col">
        <div className="border-b border-slate-100 px-5 py-5">
          <Brand />
        </div>
        <nav aria-label="Main" className="flex-1 space-y-1 overflow-y-auto px-3">
          <p className="px-3 pb-1 text-[10px] font-bold uppercase tracking-[0.12em] text-slate-400">
            Menu
          </p>
          <NavItems items={visible} />
        </nav>
        <div className="shrink-0 space-y-2 border-t border-slate-200 p-3">
          <ThemeToggle className="w-full text-slate-600 hover:bg-accent-50 hover:text-accent-700" />
          <div className="flex items-center gap-2 rounded-xl bg-slate-50 p-2">
            <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-accent-600 text-xs font-bold text-white">
              {(profile?.display_name ?? '?').slice(0, 1).toUpperCase()}
            </span>
            <p className="min-w-0 flex-1 truncate text-xs font-semibold text-slate-800">
              {profile?.display_name ?? 'Signed in'}
            </p>
            <button
              type="button"
              onClick={signOut}
              title="Sign out"
              aria-label="Sign out"
              className="rounded-lg p-1.5 text-slate-500 hover:bg-white hover:text-rose-600"
            >
              <LogOut className="size-4" aria-hidden />
            </button>
          </div>
        </div>
      </aside>

      <div className="flex min-h-dvh flex-col">
        {/* Mobile top bar */}
        <header className="flex items-center justify-between border-b border-slate-200 bg-white px-4 py-3 lg:hidden">
          <button
            type="button"
            aria-label="Open navigation"
            aria-expanded={drawerOpen}
            onClick={() => setDrawerOpen(true)}
            className="rounded-lg p-2 text-slate-600 hover:bg-slate-100"
          >
            <Menu className="size-5" aria-hidden />
          </button>
          <Brand compact />
          <div className="flex items-center gap-1">
            <ThemeToggle className="text-slate-600 [&_span]:hidden" />
            <button type="button" onClick={signOut} className="text-xs text-slate-500">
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
              className="absolute inset-y-0 left-0 w-72 space-y-1.5 overflow-y-auto bg-white p-3 shadow-xl"
            >
              <button
                type="button"
                aria-label="Close navigation"
                onClick={() => setDrawerOpen(false)}
                className="mb-2 rounded-lg p-2 text-slate-600 hover:bg-slate-100"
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
                    isActive ? 'font-semibold text-accent-600' : 'text-slate-600',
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
