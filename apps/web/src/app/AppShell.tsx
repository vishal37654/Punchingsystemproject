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

import { Menu, PanelLeftClose, PanelLeftOpen, Search, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link, NavLink, Outlet } from 'react-router-dom'

import { Logo } from '@/components/Logo'
import { useAuth } from '@/features/auth/AuthProvider'
import { AccountMenu } from './AccountMenu'
import { ThemeSwitch } from './ThemeSwitch'
import { cn } from '@/lib/utils'
import { NAV_ITEMS, type NavItem } from './navigation'

/** Remembering the rail is a convenience; a storage failure must not stop
 *  the app from rendering, so every access is guarded. */
const RAIL_KEY = 'canteen.rail'

function navClass(isActive: boolean, collapsed?: boolean) {
  return cn(
    'flex items-center gap-3 rounded-xl py-2.5 text-sm font-medium transition',
    collapsed ? 'justify-center px-2' : 'px-3',
    isActive
      ? 'bg-accent-600 text-white shadow-[0_6px_16px_-6px_rgb(11_95_212/0.7)]'
      : 'text-slate-600 hover:bg-accent-50 hover:text-accent-700',
  )
}

function NavItems({
  items,
  onNavigate,
  collapsed,
}: {
  items: NavItem[]
  onNavigate?: () => void
  collapsed?: boolean
}) {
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
            // The label is the accessible name whenever it is on screen; when
            // the rail is collapsed it stays in the DOM for screen readers and
            // the title carries it for the mouse, so an icon is never the only
            // thing naming a destination.
            title={collapsed ? item.label : undefined}
            className={({ isActive }) => navClass(isActive, collapsed)}
          >
            {Icon && <Icon className="size-4 shrink-0" aria-hidden />}
            <span className={cn(collapsed && 'sr-only')}>{item.label}</span>
          </NavLink>
        )
      })}
    </>
  )
}

const NAV_BUTTON =
  'grid size-9 shrink-0 place-items-center rounded-xl bg-white/10 text-white ring-1 ring-white/15 transition hover:bg-white/20'

function Wordmark() {
  return <span className="text-base font-extrabold tracking-tight text-accent-600">CanteenIQ</span>
}

/** The plate is an explicit white, not the bg-white utility: that one is
 *  remapped to a dark surface in dark mode, and the plate is here so the
 *  artwork is never asked to sit on - or be inverted for - a dark background.
 *  A logo is not ours to recolour. */
function Brand({ compact }: { compact?: boolean }) {
  return (
    <Logo
      className={cn(
        'max-w-44 rounded-lg bg-[#ffffff] p-1.5 shadow-sm ring-1 ring-black/5',
        compact ? 'h-8' : 'h-10',
      )}
      wordmark={<Wordmark />}
    />
  )
}

export function AppShell() {
  const { permissions } = useAuth()
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [collapsed, setCollapsed] = useState(() => {
    try {
      return localStorage.getItem(RAIL_KEY) === 'collapsed'
    } catch {
      return false
    }
  })

  useEffect(() => {
    try {
      localStorage.setItem(RAIL_KEY, collapsed ? 'collapsed' : 'open')
    } catch {
      // Not remembered across visits; still applied for this one.
    }
  }, [collapsed])

  const visible = NAV_ITEMS.filter((item) => permissions.has(item.permission))
  const primary = visible.filter((item) => item.primary).slice(0, 4)

  return (
    <div
      className={cn(
        'min-h-dvh bg-shell lg:grid',
        collapsed ? 'lg:grid-cols-[4.75rem_1fr]' : 'lg:grid-cols-[16.5rem_1fr]',
      )}
    >
      {/* Desktop rail */}
      <aside className="hidden border-r border-slate-200 bg-white lg:sticky lg:top-0 lg:flex lg:h-dvh lg:flex-col">
        <div className={cn('border-b border-slate-100 py-5', collapsed ? 'px-2' : 'px-5')}>
          <Brand compact={collapsed} />
        </div>
        <nav aria-label="Main" className="flex-1 space-y-1 overflow-y-auto px-3 pt-2">
          {!collapsed && (
            <p className="px-3 pb-1 text-[10px] font-bold uppercase tracking-[0.12em] text-slate-400">
              Menu
            </p>
          )}
          <NavItems items={visible} collapsed={collapsed} />
        </nav>
      </aside>

      <div className="flex min-h-dvh flex-col">
        {/* One top bar on every width. The account menu is the only way out,
            so it must never be somewhere a long page can push off screen. */}
        {/* The bar is the darkest surface on screen and everything in it is
            white: chrome sits behind the data rather than competing with it.
            Only controls that do something are here - the reference bar's
            support and chat glyphs would be buttons that lead nowhere. */}
        <header className="sticky top-0 z-30 flex items-center gap-2.5 bg-nav px-4 py-2.5 text-white shadow-[0_10px_26px_-20px_rgb(10_82_186/0.95)] lg:px-6">
          <button
            type="button"
            aria-label="Open navigation"
            aria-expanded={drawerOpen}
            onClick={() => setDrawerOpen(true)}
            className={cn(NAV_BUTTON, 'lg:hidden')}
          >
            <Menu className="size-5" aria-hidden />
          </button>
          <button
            type="button"
            onClick={() => setCollapsed((v) => !v)}
            aria-label={collapsed ? 'Expand the sidebar' : 'Collapse the sidebar'}
            aria-pressed={collapsed}
            title={collapsed ? 'Expand the sidebar' : 'Collapse the sidebar'}
            className={cn(NAV_BUTTON, 'hidden lg:grid')}
          >
            {collapsed ? (
              <PanelLeftOpen className="size-5" aria-hidden />
            ) : (
              <PanelLeftClose className="size-5" aria-hidden />
            )}
          </button>

          {/* The artwork on small screens, where the rail that carries it is
              closed; the name and what it does on wide ones. */}
          <span className="lg:hidden">
            <Brand compact />
          </span>
          <span className="hidden min-w-0 lg:block">
            <span className="block font-display text-base font-bold leading-tight">CanteenIQ</span>
            <span className="block truncate text-[11px] leading-tight text-white/75">
              Canteen Punch Analytics
            </span>
          </span>

          <span className="ml-auto" />

          {/* Gated on the same permission as the page it opens: a glyph that
              lands on "no access" is worse than no glyph. */}
          {permissions.has('punch.view') && (
            <Link
              to="/punches"
              title="Search punches"
              aria-label="Search punches"
              className={NAV_BUTTON}
            >
              <Search className="size-4" aria-hidden />
            </Link>
          )}
          <ThemeSwitch />
          <AccountMenu />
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
