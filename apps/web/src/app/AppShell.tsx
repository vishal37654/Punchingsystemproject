import { Menu, X } from 'lucide-react'
import { useState } from 'react'
import { NavLink, Outlet } from 'react-router-dom'
import { useAuth } from '@/features/auth/AuthProvider'
import { cn } from '@/lib/utils'
import { NAV_ITEMS } from './navigation'

function navClass({ isActive }: { isActive: boolean }) {
  return cn(
    'block rounded-md px-3 py-2 text-sm',
    isActive ? 'bg-brand-600 font-medium text-white' : 'text-slate-700 hover:bg-slate-100',
  )
}

export function AppShell() {
  const { permissions, profile, signOut } = useAuth()
  const [drawerOpen, setDrawerOpen] = useState(false)

  const visible = NAV_ITEMS.filter((item) => permissions.has(item.permission))
  const primary = visible.filter((item) => item.primary).slice(0, 4)

  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[16rem_1fr]">
      {/* Desktop sidebar */}
      <aside className="hidden border-r border-slate-200 bg-white lg:block">
        <div className="px-4 py-5">
          <p className="text-sm font-semibold text-slate-900">Canteen Punching</p>
          <p className="truncate text-xs text-slate-500">{profile?.display_name ?? 'Signed in'}</p>
        </div>
        <nav aria-label="Main" className="space-y-1 px-2 pb-6">
          {visible.map((item) => (
            <NavLink key={item.path} to={item.path} end={item.path === '/'} className={navClass}>
              {item.label}
            </NavLink>
          ))}
        </nav>
      </aside>

      <div className="flex min-h-dvh flex-col">
        {/* Mobile top bar */}
        <header className="flex items-center justify-between border-b border-slate-200 bg-white px-4 py-3 lg:hidden">
          <button
            type="button"
            aria-label="Open navigation"
            aria-expanded={drawerOpen}
            onClick={() => setDrawerOpen(true)}
            className="rounded-md p-2 hover:bg-slate-100"
          >
            <Menu className="size-5" aria-hidden />
          </button>
          <p className="text-sm font-semibold">Canteen Punching</p>
          <button type="button" onClick={signOut} className="text-sm text-slate-600">
            Sign out
          </button>
        </header>

        {drawerOpen && (
          <div className="fixed inset-0 z-40 lg:hidden">
            <div
              className="absolute inset-0 bg-slate-900/40"
              onClick={() => setDrawerOpen(false)}
              aria-hidden
            />
            <nav
              aria-label="Main"
              className="absolute inset-y-0 left-0 w-72 overflow-y-auto bg-white p-3 shadow-xl"
            >
              <button
                type="button"
                aria-label="Close navigation"
                onClick={() => setDrawerOpen(false)}
                className="mb-2 rounded-md p-2 hover:bg-slate-100"
              >
                <X className="size-5" aria-hidden />
              </button>
              {visible.map((item) => (
                <NavLink
                  key={item.path}
                  to={item.path}
                  end={item.path === '/'}
                  onClick={() => setDrawerOpen(false)}
                  className={navClass}
                >
                  {item.label}
                </NavLink>
              ))}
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
          {primary.map((item) => (
            <NavLink
              key={item.path}
              to={item.path}
              end={item.path === '/'}
              className={({ isActive }) =>
                cn(
                  'px-2 py-3 text-center text-xs',
                  isActive ? 'font-semibold text-brand-700' : 'text-slate-600',
                )
              }
            >
              {item.label.replace(' Analytics', '')}
            </NavLink>
          ))}
        </nav>
      </div>
    </div>
  )
}
