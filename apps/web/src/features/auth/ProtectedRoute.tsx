import { Navigate, Outlet, useLocation } from 'react-router-dom'
import type { Permission } from '@/types/permissions'
import { useAuth } from './AuthProvider'

function Centered({ children }: { children: React.ReactNode }) {
  return <div className="grid min-h-dvh place-items-center p-6 text-slate-600">{children}</div>
}

export function ProtectedRoute() {
  const { session, loading, disabled, signOut } = useAuth()
  const location = useLocation()

  if (!session) return <Navigate to="/login" replace state={{ from: location.pathname }} />
  if (loading) return <Centered>Loading your account…</Centered>

  if (disabled) {
    return (
      <Centered>
        <div className="max-w-sm space-y-3 text-center">
          <h1 className="text-lg font-semibold text-slate-900">Account disabled</h1>
          <p className="text-sm">
            This account cannot access the application. Contact an administrator.
          </p>
          <button
            type="button"
            onClick={signOut}
            className="rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white"
          >
            Sign out
          </button>
        </div>
      </Centered>
    )
  }

  return <Outlet />
}

/** Route guard for a single permission. The matching RLS policy is the real
 *  enforcement; this only avoids showing a page that cannot load data. */
export function RequirePermission({ permission }: { permission: Permission }) {
  const { permissions } = useAuth()

  if (!permissions.has(permission)) {
    return (
      <Centered>
        <div className="max-w-sm space-y-2 text-center">
          <h1 className="text-lg font-semibold text-slate-900">Not permitted</h1>
          <p className="text-sm">You do not have the «{permission}» permission.</p>
        </div>
      </Centered>
    )
  }

  return <Outlet />
}
