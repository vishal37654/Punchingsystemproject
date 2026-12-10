import {
  LayoutDashboard,
  ListFilter,
  Upload,
  Users,
  type LucideIcon,
} from 'lucide-react'

import type { Permission } from '@/types/permissions'

export type NavItem = {
  path: string
  label: string
  permission: Permission
  /** Shown in the mobile bottom bar. Keep this list short. */
  primary?: boolean
  /** Sidebar glyph. Only the built pages carry one; the rest never render. */
  icon?: LucideIcon
  /** False while the page is still a placeholder. Such items are kept here so
   *  the spec's menu stays documented and re-enabling one is a single flag, but
   *  they are hidden: a menu full of "coming in Milestone 4" cards makes the
   *  working pages harder to find and says nothing useful. The routes still
   *  exist, so a saved link does not 404. */
  built?: boolean
}

/** The full menu from PRD 9.1, in spec order. Visibility is permission-driven;
 *  RLS remains the enforcement layer. */
export const ALL_NAV_ITEMS: NavItem[] = [
  { path: '/', label: 'Overview', permission: 'dashboard.view', primary: true, built: true, icon: LayoutDashboard },
  { path: '/analytics/daily', label: 'Daily Analytics', permission: 'analytics.view' },
  { path: '/analytics/departments', label: 'Department Analytics', permission: 'analytics.view' },
  { path: '/analytics/contractors', label: 'Contractor Analytics', permission: 'analytics.view' },
  { path: '/analytics/canteens', label: 'Canteen Analytics', permission: 'analytics.view' },
  { path: '/analytics/employees', label: 'Role Dashboard', permission: 'analytics.view', primary: true, built: true, icon: Users },
  { path: '/punches', label: 'Punch Explorer', permission: 'punch.view', primary: true, built: true, icon: ListFilter },
  { path: '/duplicates', label: 'Duplicate Review', permission: 'duplicates.review' },
  { path: '/reports', label: 'Custom Reports', permission: 'reports.view' },
  // The page WRITES, so it is gated on the write permission. imports.view only
  // opens the history page; a reader shown an upload form that the database
  // then refuses has been lied to by the menu.
  { path: '/imports/upload', label: 'Upload Workbook', permission: 'imports.retry', primary: true, built: true, icon: Upload },
  { path: '/imports', label: 'Import History', permission: 'imports.view' },
  { path: '/automation', label: 'Email Automation', permission: 'automation.manage' },
  { path: '/mappings/employees', label: 'Employee Mapping', permission: 'mappings.manage' },
  { path: '/mappings/canteens', label: 'Canteen Mapping', permission: 'mappings.manage' },
  { path: '/users', label: 'Users & Roles', permission: 'users.view' },
  { path: '/audit', label: 'Audit Logs', permission: 'audit.view' },
  { path: '/settings', label: 'Settings', permission: 'settings.manage' },
]

/** What the sidebar renders: the pages that actually do something. */
export const NAV_ITEMS: NavItem[] = ALL_NAV_ITEMS.filter((item) => item.built)
