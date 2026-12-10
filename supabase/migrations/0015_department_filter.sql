-- A department filter on every report.
--
-- Department is the one dimension both worksheets carry, which makes it the
-- only breakdown that can be offered everywhere. CONTRACT LIST holds
-- department names and the EXECUTIVE sheet holds department codes; they are
-- NOT reconciled here. A code is offered as a code until someone supplies the
-- mapping, rather than being dressed up as a name.
--
-- The value compared is btrim(department_snapshot). A blank and a null both
-- mean "not recorded" and neither is a department, so a filter never matches
-- them: a row with no department cannot be claimed to belong to one. The
-- reports say so where the filter is shown.
--
-- Like the time window, a null p_department means no filter at all, so every
-- existing call keeps its current result.
--
-- The functions are dropped and recreated rather than replaced, because adding
-- a defaulted parameter creates a second overload instead of changing the
-- first, and the old call would then be ambiguous.

create or replace function app.department_matches(p_department text, p_filter text)
returns boolean
language sql
immutable
parallel safe
set search_path = ''
as $$
  select p_filter is null
      or nullif(btrim(p_department), '') = nullif(btrim(p_filter), '');
$$;

comment on function app.department_matches(text, text) is
  'True when a punch belongs to the filtered department. A null filter accepts '
  'everything; a row with a blank or null department is never claimed by a '
  'filter, because "not recorded" is not a department.';

-- ---------------------------------------------------------------------------
-- The options list. Deliberately scoped the same way as the report it feeds,
-- so a filter never offers a department that would return nothing.
-- ---------------------------------------------------------------------------
create or replace function public.get_punch_departments(
  p_from      date,
  p_to        date,
  p_sheet     text default null,
  p_category  text default null,
  p_time_from time default null,
  p_time_to   time default null
)
returns table (department text, punches bigint)
language plpgsql
security invoker
set search_path = ''
as $$
begin
  perform app.assert_can_read_punches();

  return query
  select nullif(btrim(pe.department_snapshot), ''),
         count(*)::bigint
  from public.punch_events pe
  where pe.punch_date between p_from and p_to
    and (p_sheet is null or pe.source_sheet = p_sheet)
    and (p_sheet is null or pe.category_snapshot is not distinct from p_category)
    and app.time_in_window(pe.punch_time, p_time_from, p_time_to)
    and nullif(btrim(pe.department_snapshot), '') is not null
  group by 1
  order by 1;
end;
$$;

drop function if exists public.get_punch_roles(date, date, time, time);
drop function if exists public.get_role_members(date, date, text, text, time, time);
drop function if exists public.get_punch_trend(date, date, text, text, time, time);
drop function if exists public.get_role_doors(date, date, text, text, time, time);
drop function if exists public.get_role_departments(date, date, text, text, time, time);

create function public.get_punch_roles(
  p_from       date,
  p_to         date,
  p_time_from  time default null,
  p_time_to    time default null,
  p_department text default null
)
returns table (
  source_sheet text,
  category     text,
  punches      bigint,
  people       bigint,
  days         bigint
)
language plpgsql
security invoker
set search_path = ''
as $$
begin
  perform app.assert_can_read_punches();

  return query
  select pe.source_sheet,
         pe.category_snapshot,
         count(*)::bigint,
         count(distinct pe.source_employee_identifier)::bigint,
         count(distinct pe.punch_date)::bigint
  from public.punch_events pe
  where pe.punch_date between p_from and p_to
    and app.time_in_window(pe.punch_time, p_time_from, p_time_to)
    and app.department_matches(pe.department_snapshot, p_department)
  group by 1, 2
  order by 3 desc;
end;
$$;

create function public.get_role_members(
  p_from       date,
  p_to         date,
  p_sheet      text,
  p_category   text default null,
  p_time_from  time default null,
  p_time_to    time default null,
  p_department text default null
)
returns table (
  identifier    text,
  employee_name text,
  departments   text,
  punches       bigint,
  days          bigint,
  first_punch   time,
  last_punch    time
)
language plpgsql
security invoker
set search_path = ''
as $$
begin
  perform app.assert_can_read_punches();

  return query
  select pe.source_employee_identifier,
         (array_agg(distinct pe.employee_name_snapshot))[1],
         string_agg(distinct pe.department_snapshot, ', '),
         count(*)::bigint,
         count(distinct pe.punch_date)::bigint,
         min(pe.punch_time),
         max(pe.punch_time)
  from public.punch_events pe
  where pe.punch_date between p_from and p_to
    and pe.source_sheet = p_sheet
    and pe.category_snapshot is not distinct from p_category
    and app.time_in_window(pe.punch_time, p_time_from, p_time_to)
    and app.department_matches(pe.department_snapshot, p_department)
  group by 1
  order by 4 desc, 1;
end;
$$;

create function public.get_punch_trend(
  p_from       date,
  p_to         date,
  p_sheet      text default null,
  p_category   text default null,
  p_time_from  time default null,
  p_time_to    time default null,
  p_department text default null
)
returns table (
  punch_date date,
  hour       smallint,
  punches    bigint
)
language plpgsql
security invoker
set search_path = ''
as $$
begin
  perform app.assert_can_read_punches();

  return query
  select pe.punch_date,
         extract(hour from pe.punch_time)::smallint,
         count(*)::bigint
  from public.punch_events pe
  where pe.punch_date between p_from and p_to
    and pe.punch_time is not null
    and (p_sheet is null or pe.source_sheet = p_sheet)
    and (p_sheet is null or pe.category_snapshot is not distinct from p_category)
    and app.time_in_window(pe.punch_time, p_time_from, p_time_to)
    and app.department_matches(pe.department_snapshot, p_department)
  group by 1, 2
  order by 1, 2;
end;
$$;

create function public.get_role_doors(
  p_from       date,
  p_to         date,
  p_sheet      text,
  p_category   text default null,
  p_time_from  time default null,
  p_time_to    time default null,
  p_department text default null
)
returns table (door text, punches bigint, people bigint)
language plpgsql
security invoker
set search_path = ''
as $$
begin
  perform app.assert_can_read_punches();

  return query
  select coalesce(pe.location_snapshot, 'Not recorded'),
         count(*)::bigint,
         count(distinct pe.source_employee_identifier)::bigint
  from public.punch_events pe
  where pe.punch_date between p_from and p_to
    and pe.source_sheet = p_sheet
    and pe.category_snapshot is not distinct from p_category
    and pe.location_snapshot is not null
    and app.time_in_window(pe.punch_time, p_time_from, p_time_to)
    and app.department_matches(pe.department_snapshot, p_department)
  group by 1
  order by 2 desc;
end;
$$;

create function public.get_role_departments(
  p_from       date,
  p_to         date,
  p_sheet      text,
  p_category   text default null,
  p_time_from  time default null,
  p_time_to    time default null,
  p_department text default null
)
returns table (department text, punches bigint, people bigint)
language plpgsql
security invoker
set search_path = ''
as $$
begin
  perform app.assert_can_read_punches();

  return query
  select coalesce(nullif(btrim(pe.department_snapshot), ''), 'Not recorded'),
         count(*)::bigint,
         count(distinct pe.source_employee_identifier)::bigint
  from public.punch_events pe
  where pe.punch_date between p_from and p_to
    and pe.source_sheet = p_sheet
    and pe.category_snapshot is not distinct from p_category
    and app.time_in_window(pe.punch_time, p_time_from, p_time_to)
    and app.department_matches(pe.department_snapshot, p_department)
  group by 1
  order by 2 desc;
end;
$$;

-- The overview counts the same scope, so it takes the same filter.
drop function if exists public.get_dashboard_summary(date, date, text);

create function public.get_dashboard_summary(
  p_from       date,
  p_to         date,
  p_source     text default null,
  p_department text default null
)
returns table (
  total_punch_rows           bigint,
  unique_employees           bigint,
  unmapped_source_employees  bigint,
  departments                bigint,
  contractors                bigint,
  canteen_locations          bigint,
  duplicate_candidates       bigint,
  rejected_rows              bigint,
  last_import_at             timestamptz
)
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if not app.has_permission('dashboard.view') then
    raise exception 'permission denied: dashboard.view' using errcode = '42501';
  end if;

  if p_from > p_to then
    raise exception 'p_from must not be after p_to';
  end if;

  return query
  with scoped as (
    select pe.*
    from public.punch_events pe
    where pe.punch_date between p_from and p_to
      and (p_source is null or pe.source_sheet = p_source)
      and app.department_matches(pe.department_snapshot, p_department)
  )
  select
    (select count(*) from scoped),
    -- Distinct employee codes in the source, not mapped people. An identifier
    -- is scoped to its worksheet, so the same value on both sheets is counted
    -- once per sheet rather than silently merged into one person.
    (select count(distinct (s.source_sheet, s.source_employee_identifier)) from scoped s),
    0::bigint,
    (select count(distinct nullif(btrim(s.department_snapshot), '')) from scoped s),
    (select count(distinct nullif(btrim(s.contractor_snapshot), '')) from scoped s),
    (select count(distinct s.canteen_location_id) from scoped s where s.canteen_location_id is not null),
    (select count(*) from scoped s where s.duplicate_status = 'CANDIDATE'),
    -- Rejected rows belong to an import batch, not to a punch date, so they
    -- are scoped by when the batch ran - and a department filter cannot reach
    -- them, because a rejected row never became a punch_event.
    (select coalesce(sum(b.rows_rejected), 0)
       from public.import_batches b
      where b.created_at::date between p_from and p_to),
    (select max(b.completed_at)
       from public.import_batches b
      where b.status = 'COMPLETED');
end;
$$;

create index if not exists punch_events_department_snapshot_idx
  on punch_events (department_snapshot, punch_date);

revoke all on function app.department_matches(text, text) from public, anon;
revoke all on function public.get_punch_departments(date, date, text, text, time, time) from public, anon;
revoke all on function public.get_punch_roles(date, date, time, time, text) from public, anon;
revoke all on function public.get_role_members(date, date, text, text, time, time, text) from public, anon;
revoke all on function public.get_punch_trend(date, date, text, text, time, time, text) from public, anon;
revoke all on function public.get_role_doors(date, date, text, text, time, time, text) from public, anon;
revoke all on function public.get_role_departments(date, date, text, text, time, time, text) from public, anon;
revoke all on function public.get_dashboard_summary(date, date, text, text) from public, anon;

grant execute on function app.department_matches(text, text) to authenticated;
grant execute on function public.get_punch_departments(date, date, text, text, time, time) to authenticated;
grant execute on function public.get_punch_roles(date, date, time, time, text) to authenticated;
grant execute on function public.get_role_members(date, date, text, text, time, time, text) to authenticated;
grant execute on function public.get_punch_trend(date, date, text, text, time, time, text) to authenticated;
grant execute on function public.get_role_doors(date, date, text, text, time, time, text) to authenticated;
grant execute on function public.get_role_departments(date, date, text, text, time, time, text) to authenticated;
grant execute on function public.get_dashboard_summary(date, date, text, text) to authenticated;
