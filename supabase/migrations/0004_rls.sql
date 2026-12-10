-- Milestone 1 — access control enforced in the database (PRD 4.2, 6.1).
--
-- Rules this migration must uphold:
--   * RLS is enabled on every table reachable through the Supabase API.
--   * Access is denied by default. A table with no matching policy returns
--     nothing, which is the intended outcome for anonymous callers.
--   * Permissions are checked by code, not by role name.
--   * A user whose profile is missing or inactive has no permissions at all.
--   * Ingestion and other privileged writes have no policy here on purpose:
--     they run with the service-role key from a trusted server context, which
--     bypasses RLS, and must never be reachable from the browser.

-- Private schema. Not exposed through PostgREST, so these helpers cannot be
-- called directly as RPCs by a client.
create schema if not exists app;
revoke all on schema app from public;
grant usage on schema app to authenticated;

-- security definer so a user can be checked against role_permissions without
-- being able to read those tables. search_path is pinned empty and every name
-- is fully qualified, so the function cannot be hijacked by a caller's path.
create or replace function app.has_permission(p_code text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.profiles pr
    join public.user_roles ur on ur.user_id = pr.id
    join public.role_permissions rp on rp.role_id = ur.role_id
    join public.permissions p on p.id = rp.permission_id
    where pr.id = auth.uid()
      and pr.is_active
      and p.code = p_code
  );
$$;

comment on function app.has_permission(text) is
  'True when the current user is active and holds the given permission code.';

-- Returns the caller''s own permission codes, for menu and route rendering.
-- Rendering is cosmetic; these same codes are checked again by every policy.
create or replace function public.get_my_permissions()
returns table (code text)
language sql
stable
security definer
set search_path = ''
as $$
  select distinct p.code
  from public.profiles pr
  join public.user_roles ur on ur.user_id = pr.id
  join public.role_permissions rp on rp.role_id = ur.role_id
  join public.permissions p on p.id = rp.permission_id
  where pr.id = auth.uid()
    and pr.is_active;
$$;

revoke all on function public.get_my_permissions() from public, anon;
grant execute on function public.get_my_permissions() to authenticated;

-- Keeps updated_at honest on the tables that declare it.
create or replace function app.touch_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

create trigger profiles_touch before update on profiles
  for each row execute function app.touch_updated_at();
create trigger employees_touch before update on employees
  for each row execute function app.touch_updated_at();

-- ---------------------------------------------------------------------------
-- Enable RLS everywhere. Nothing below this line is readable without a policy.
-- ---------------------------------------------------------------------------
alter table profiles                   enable row level security;
alter table roles                      enable row level security;
alter table permissions                enable row level security;
alter table user_roles                 enable row level security;
alter table role_permissions           enable row level security;
alter table employees                  enable row level security;
alter table employee_source_identifiers enable row level security;
alter table departments                enable row level security;
alter table contractors                enable row level security;
alter table canteen_locations          enable row level security;
alter table email_imports              enable row level security;
alter table import_batches             enable row level security;
alter table automation_runs            enable row level security;
alter table processing_errors          enable row level security;
alter table contract_punch_raw         enable row level security;
alter table executive_punch_raw        enable row level security;
alter table punch_events               enable row level security;
alter table duplicate_reviews          enable row level security;
alter table audit_logs                 enable row level security;

-- Defence in depth: the anonymous role gets no table privileges at all, so a
-- missing or mistaken policy cannot expose data to an unauthenticated caller.
revoke all on all tables in schema public from anon;
grant select, insert, update, delete on all tables in schema public to authenticated;

-- The statements above apply to the tables that exist right now. This makes the
-- same rule the default for tables created later by this role, so a future
-- migration cannot reintroduce anonymous access by forgetting to revoke it.
alter default privileges in schema public revoke all on tables from anon;

-- ---------------------------------------------------------------------------
-- Profiles and access control
-- ---------------------------------------------------------------------------

-- Deliberately not gated on is_active: a disabled user must be able to read
-- their own row so the application can tell them the account is disabled.
create policy profiles_select_self on profiles
  for select to authenticated
  using (id = auth.uid());

create policy profiles_select_admin on profiles
  for select to authenticated
  using (app.has_permission('users.view'));

create policy profiles_write_admin on profiles
  for all to authenticated
  using (app.has_permission('users.manage'))
  with check (app.has_permission('users.manage'));

create policy roles_select on roles
  for select to authenticated
  using (app.has_permission('users.view') or app.has_permission('roles.manage'));

create policy roles_write on roles
  for all to authenticated
  using (app.has_permission('roles.manage'))
  with check (app.has_permission('roles.manage'));

create policy permissions_select on permissions
  for select to authenticated
  using (app.has_permission('users.view') or app.has_permission('roles.manage'));

create policy role_permissions_select on role_permissions
  for select to authenticated
  using (app.has_permission('users.view') or app.has_permission('roles.manage'));

create policy role_permissions_write on role_permissions
  for all to authenticated
  using (app.has_permission('roles.manage'))
  with check (app.has_permission('roles.manage'));

create policy user_roles_select_self on user_roles
  for select to authenticated
  using (user_id = auth.uid());

create policy user_roles_select_admin on user_roles
  for select to authenticated
  using (app.has_permission('users.view'));

create policy user_roles_write on user_roles
  for all to authenticated
  using (app.has_permission('users.manage'))
  with check (app.has_permission('users.manage'));

-- ---------------------------------------------------------------------------
-- Master data
-- ---------------------------------------------------------------------------
create policy employees_select on employees
  for select to authenticated
  using (app.has_permission('employee.view'));

create policy employees_write on employees
  for all to authenticated
  using (app.has_permission('mappings.manage'))
  with check (app.has_permission('mappings.manage'));

create policy source_identifiers_select on employee_source_identifiers
  for select to authenticated
  using (app.has_permission('employee.view') or app.has_permission('mappings.manage'));

create policy source_identifiers_write on employee_source_identifiers
  for all to authenticated
  using (app.has_permission('mappings.manage'))
  with check (app.has_permission('mappings.manage'));

create policy departments_select on departments
  for select to authenticated
  using (app.has_permission('analytics.view') or app.has_permission('mappings.manage'));

create policy departments_write on departments
  for all to authenticated
  using (app.has_permission('mappings.manage'))
  with check (app.has_permission('mappings.manage'));

create policy contractors_select on contractors
  for select to authenticated
  using (app.has_permission('analytics.view') or app.has_permission('mappings.manage'));

create policy contractors_write on contractors
  for all to authenticated
  using (app.has_permission('mappings.manage'))
  with check (app.has_permission('mappings.manage'));

create policy canteen_locations_select on canteen_locations
  for select to authenticated
  using (app.has_permission('analytics.view') or app.has_permission('mappings.manage'));

create policy canteen_locations_write on canteen_locations
  for all to authenticated
  using (app.has_permission('mappings.manage'))
  with check (app.has_permission('mappings.manage'));

-- ---------------------------------------------------------------------------
-- Ingestion history. Read-only to users; written by the service role.
-- ---------------------------------------------------------------------------
create policy email_imports_select on email_imports
  for select to authenticated
  using (app.has_permission('imports.view'));

create policy import_batches_select on import_batches
  for select to authenticated
  using (app.has_permission('imports.view'));

create policy automation_runs_select on automation_runs
  for select to authenticated
  using (app.has_permission('imports.view') or app.has_permission('automation.manage'));

create policy processing_errors_select on processing_errors
  for select to authenticated
  using (app.has_permission('imports.view'));

-- ---------------------------------------------------------------------------
-- Punch data. No user-facing write policy: rows are created only by the
-- ingestion path running under the service role.
-- ---------------------------------------------------------------------------
create policy contract_punch_raw_select on contract_punch_raw
  for select to authenticated
  using (app.has_permission('punch.view'));

create policy executive_punch_raw_select on executive_punch_raw
  for select to authenticated
  using (app.has_permission('punch.view'));

create policy punch_events_select on punch_events
  for select to authenticated
  using (app.has_permission('punch.view') or app.has_permission('analytics.view'));

create policy duplicate_reviews_select on duplicate_reviews
  for select to authenticated
  using (app.has_permission('duplicates.review') or app.has_permission('punch.view'));

create policy duplicate_reviews_write on duplicate_reviews
  for all to authenticated
  using (app.has_permission('duplicates.review'))
  with check (app.has_permission('duplicates.review'));

-- ---------------------------------------------------------------------------
-- Audit log. Readable with audit.view; append-only from trusted server code,
-- so no insert/update/delete policy is defined for users.
-- ---------------------------------------------------------------------------
create policy audit_logs_select on audit_logs
  for select to authenticated
  using (app.has_permission('audit.view'));

-- punch_events.source_record_id points at contract_punch_raw.id or
-- executive_punch_raw.id depending on source_sheet, so it carries no single
-- foreign key. The (source_sheet, source_record_id) unique constraint is what
-- keeps normalization idempotent.
comment on column punch_events.source_record_id is
  'Row id in contract_punch_raw or executive_punch_raw, selected by source_sheet.';
