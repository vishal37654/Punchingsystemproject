import { createBrowserRouter } from 'react-router-dom'
import { AppShell } from '@/app/AppShell'
import { PlaceholderPage } from '@/app/PlaceholderPage'
import { LoginPage } from '@/features/auth/LoginPage'
import { ProtectedRoute, RequirePermission } from '@/features/auth/ProtectedRoute'
import { OverviewPage } from '@/features/dashboard/OverviewPage'
import { EmployeeMappingPage } from '@/features/mappings/EmployeeMappingPage'
import { PunchExplorerPage } from '@/features/punches/PunchExplorerPage'
import type { Permission } from '@/types/permissions'

/** Routes not yet implemented, each still behind its own permission guard so the
 *  access model is wired from the start. */
const pending: { path: string; permission: Permission; milestone: string }[] = [
  { path: 'analytics/daily', permission: 'analytics.view', milestone: 'Milestone 4' },
  { path: 'analytics/departments', permission: 'analytics.view', milestone: 'Milestone 4' },
  { path: 'analytics/contractors', permission: 'analytics.view', milestone: 'Milestone 4' },
  { path: 'analytics/canteens', permission: 'analytics.view', milestone: 'Milestone 4' },
  { path: 'duplicates', permission: 'duplicates.review', milestone: 'Milestone 4' },
  { path: 'reports', permission: 'reports.view', milestone: 'Milestone 4' },
  { path: 'imports', permission: 'imports.view', milestone: 'Milestone 2' },
  { path: 'automation', permission: 'automation.manage', milestone: 'Milestone 3' },
  { path: 'mappings/canteens', permission: 'mappings.manage', milestone: 'Milestone 2' },
  { path: 'users', permission: 'users.view', milestone: 'Milestone 1' },
  { path: 'audit', permission: 'audit.view', milestone: 'Milestone 6' },
  { path: 'settings', permission: 'settings.manage', milestone: 'Milestone 6' },
]

export const router = createBrowserRouter([
  { path: '/login', element: <LoginPage /> },
  {
    element: <ProtectedRoute />,
    children: [
      {
        element: <AppShell />,
        children: [
          {
            element: <RequirePermission permission="dashboard.view" />,
            children: [{ index: true, element: <OverviewPage /> }],
          },
          {
            element: <RequirePermission permission="analytics.view" />,
            // Lazy: the charting library is most of this chunk and the page
            // is not on the first screen.
            children: [
              {
                path: 'analytics/employees',
                lazy: async () => ({
                  Component: (await import('@/features/analytics/RoleDashboardPage')).RoleDashboardPage,
                }),
              },
            ],
          },
          {
            element: <RequirePermission permission="mappings.manage" />,
            children: [{ path: 'mappings/employees', element: <EmployeeMappingPage /> }],
          },
          {
            element: <RequirePermission permission="punch.view" />,
            children: [{ path: 'punches', element: <PunchExplorerPage /> }],
          },
          {
            // imports.view gates the page; the Import button additionally needs
            // imports.retry, and RLS refuses the writes without it either way.
            element: <RequirePermission permission="imports.view" />,
            // Loaded on demand: the page pulls in an XLSX parser roughly the
            // size of the rest of the app, and most sessions never upload.
            children: [
              {
                path: 'imports/upload',
                lazy: async () => ({ Component: (await import('@/features/imports/UploadPage')).UploadPage }),
              },
            ],
          },
          ...pending.map((route) => ({
            element: <RequirePermission permission={route.permission} />,
            children: [
              { path: route.path, element: <PlaceholderPage milestone={route.milestone} /> },
            ],
          })),
          { path: '*', element: <PlaceholderPage milestone="a later milestone" /> },
        ],
      },
    ],
  },
])
