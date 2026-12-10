import type { Permission } from '@/types/permissions'

export type NavItem = {
  path: string
  label: string
  permission: Permission
  /** Shown in the mobile bottom bar. Keep this list short. */
  primary?: boolean
}

/** Main navigation from PRD 9.1, in spec order. Visibility is permission-driven;
 *  RLS remains the enforcement layer. */
export const NAV_ITEMS: NavItem[] = [
  { path: '/', label: 'Overview', permission: 'dashboard.view', primary: true },
  { path: '/analytics/daily', label: 'Daily Analytics', permission: 'analytics.view', primary: true },
  { path: '/analytics/departments', label: 'Department Analytics', permission: 'analytics.view' },
  { path: '/analytics/contractors', label: 'Contractor Analytics', permission: 'analytics.view' },
  { path: '/analytics/canteens', label: 'Canteen Analytics', permission: 'analytics.view' },
  { path: '/analytics/employees', label: 'Employee Analytics', permission: 'employee.view' },
  { path: '/punches', label: 'Punch Explorer', permission: 'punch.view', primary: true },
  { path: '/duplicates', label: 'Duplicate Review', permission: 'duplicates.review' },
  { path: '/reports', label: 'Custom Reports', permission: 'reports.view' },
  { path: '/imports/upload', label: 'Upload Workbook', permission: 'imports.view', primary: true },
  { path: '/imports', label: 'Import History', permission: 'imports.view' },
  { path: '/automation', label: 'Email Automation', permission: 'automation.manage' },
  { path: '/mappings/employees', label: 'Employee Mapping', permission: 'mappings.manage' },
  { path: '/mappings/canteens', label: 'Canteen Mapping', permission: 'mappings.manage' },
  { path: '/users', label: 'Users & Roles', permission: 'users.view' },
  { path: '/audit', label: 'Audit Logs', permission: 'audit.view' },
  { path: '/settings', label: 'Settings', permission: 'settings.manage' },
]
