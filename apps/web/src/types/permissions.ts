/** Permission codes from PRD 4.2. The UI uses these to decide what to render;
 *  the database enforces them through RLS. Hiding a menu item is not security. */
export const PERMISSIONS = [
  'dashboard.view',
  'analytics.view',
  'employee.view',
  'punch.view',
  'reports.view',
  'reports.export',
  'imports.view',
  'imports.retry',
  'duplicates.review',
  'mappings.manage',
  'users.view',
  'users.manage',
  'roles.manage',
  'email_config.manage',
  'automation.manage',
  'audit.view',
  'settings.manage',
] as const

export type Permission = (typeof PERMISSIONS)[number]

export type Profile = {
  id: string
  display_name: string | null
  is_active: boolean
  /** Public URL in the avatars bucket, or null. Written only by set_my_avatar. */
  avatar_url: string | null
}
