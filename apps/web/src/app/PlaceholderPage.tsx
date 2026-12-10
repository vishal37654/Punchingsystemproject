import { useLocation } from 'react-router-dom'
import { NAV_ITEMS } from './navigation'

/** Stands in for pages scheduled after Milestone 1 (PRD 17). One component
 *  instead of sixteen stubs. */
export function PlaceholderPage({ milestone }: { milestone: string }) {
  const { pathname } = useLocation()
  const label = NAV_ITEMS.find((item) => item.path === pathname)?.label ?? 'Page'

  return (
    <div className="space-y-2">
      <h1 className="text-xl font-semibold text-slate-900">{label}</h1>
      <p className="text-sm text-slate-600">Not built yet — scheduled for {milestone}.</p>
    </div>
  )
}
