-- Roles and permissions from PRD 4.2. Safe to re-run.
--
-- This file creates no users. The first administrator is created through a
-- controlled process (PRD 14.2 step 9): create the auth user in the Supabase
-- dashboard, then insert their profile row and grant the SUPER_ADMIN role.

insert into permissions (code, description) values
  ('dashboard.view',      'View overview'),
  ('analytics.view',      'View analytics'),
  ('employee.view',       'View employee details'),
  ('punch.view',          'View punch records'),
  ('reports.view',        'View reports'),
  ('reports.export',      'Export permitted reports'),
  ('imports.view',        'View import history'),
  ('imports.retry',       'Retry failed imports'),
  ('duplicates.review',   'Review duplicate candidates'),
  ('mappings.manage',     'Manage employee and location mappings'),
  ('users.view',          'View users'),
  ('users.manage',        'Create, edit, disable users and assign roles'),
  ('roles.manage',        'Manage roles and permissions'),
  ('email_config.manage', 'Change email matching rules'),
  ('automation.manage',   'Change schedule and automation controls'),
  ('audit.view',          'View audit logs'),
  ('settings.manage',     'Manage application settings')
on conflict (code) do update set description = excluded.description;

insert into roles (code, name, description) values
  ('SUPER_ADMIN', 'Super Administrator', 'Owns configuration, users, Gmail integration, mappings, imports and all reports'),
  ('ADMIN',       'Administrator',       'Operational administration subject to assigned permissions'),
  ('MANAGER',     'Manager',             'Views permitted analytics and downloads authorized reports'),
  ('VIEWER',      'Viewer',              'Read-only access to approved dashboards and employee details')
on conflict (code) do update set name = excluded.name, description = excluded.description;

-- Super Admin: everything.
insert into role_permissions (role_id, permission_id)
select r.id, p.id from roles r cross join permissions p
where r.code = 'SUPER_ADMIN'
on conflict do nothing;

-- Admin: all operational permissions. Role administration stays with the Super
-- Admin so an Admin cannot grant themselves more than they were given.
insert into role_permissions (role_id, permission_id)
select r.id, p.id from roles r join permissions p on p.code in (
  'dashboard.view', 'analytics.view', 'employee.view', 'punch.view',
  'reports.view', 'reports.export', 'imports.view', 'imports.retry',
  'duplicates.review', 'mappings.manage', 'users.view', 'users.manage',
  'email_config.manage', 'automation.manage', 'audit.view', 'settings.manage'
)
where r.code = 'ADMIN'
on conflict do nothing;

insert into role_permissions (role_id, permission_id)
select r.id, p.id from roles r join permissions p on p.code in (
  'dashboard.view', 'analytics.view', 'employee.view', 'punch.view',
  'reports.view', 'reports.export', 'imports.view'
)
where r.code = 'MANAGER'
on conflict do nothing;

insert into role_permissions (role_id, permission_id)
select r.id, p.id from roles r join permissions p on p.code in (
  'dashboard.view', 'analytics.view', 'employee.view', 'punch.view'
)
where r.code = 'VIEWER'
on conflict do nothing;
