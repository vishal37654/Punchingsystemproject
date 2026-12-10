-- A time-of-day window on the analytics RPCs.
--
-- The dashboard already scoped by date. Date alone cannot answer "who punched
-- during the morning window", which is the question the hour chart keeps
-- raising, so every analytics RPC gains the same optional window.
--
-- Three deliberate choices:
--
-- 1. The window WRAPS. 22:00-02:00 means the night, not the empty set. The
--    data has punches at 02:43, so a non-wrapping comparison would quietly
--    return nothing for exactly the shift that most needs looking at.
-- 2. A null bound means "no time filter", and then rows with a null punch_time
--    still count. Once a window is set those rows drop out: a row with no time
--    cannot be claimed to fall inside a time window.
-- 3. Both ends are inclusive, matching the date range immediately beside it in
--    the UI. "To 09:00" includes a punch at 09:00:00.
--
-- This filters on the stored punch_time. It is not first/last-punch logic and
-- not a duration: the meaning of the EXECUTIVE sheet's time column is still
-- unconfirmed (spec 19), and nothing here assumes one.
--
-- The functions are dropped and recreated rather than replaced, because adding
-- a defaulted parameter creates a second overload instead of changing the
-- first, and a four-argument call would then be ambiguous.

create or replace function app.time_in_window(
  p_time time,
  p_from time,
  p_to   time
)
returns boolean
language sql
immutable
parallel safe
set search_path = ''
as $$
  select case
    when p_from is null or p_to is null then true
    when p_time is null                 then false
    when p_from <= p_to                 then p_time between p_from and p_to
    else p_time >= p_from or p_time <= p_to
  end;
$$;

comment on function app.time_in_window(time, time, time) is
  'True when a punch time falls in a time-of-day window. The window wraps past '
  'midnight when the start is later than the end. A null bound disables the '
  'filter; a null time is excluded once a window is set.';

drop function if exists public.get_punch_roles(date, date);
drop function if exists public.get_role_members(date, date, text, text);
drop function if exists public.get_punch_trend(date, date, text, text);
drop function if exists public.get_role_doors(date, date, text, text);
drop function if exists public.get_role_departments(date, date, text, text);

create function public.get_punch_roles(
  p_from      date,
  p_to        date,
  p_time_from time default null,
  p_time_to   time default null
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
  group by 1, 2
  order by 3 desc;
end;
$$;

-- p_category is compared with IS NOT DISTINCT FROM so that null - the
-- EXECUTIVE sheet's single role - selects rather than matching nothing, which
-- is what `= null` would silently do.
create function public.get_role_members(
  p_from      date,
  p_to        date,
  p_sheet     text,
  p_category  text default null,
  p_time_from time default null,
  p_time_to   time default null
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
  group by 1
  order by 4 desc, 1;
end;
$$;

-- Punches per date per hour for one role, or for everyone when p_sheet is null.
create function public.get_punch_trend(
  p_from      date,
  p_to        date,
  p_sheet     text default null,
  p_category  text default null,
  p_time_from time default null,
  p_time_to   time default null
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
  group by 1, 2
  order by 1, 2;
end;
$$;

-- CONTRACT LIST only: the EXECUTIVE sheet has no Door column, so this returns
-- nothing for it rather than a fabricated dimension.
create function public.get_role_doors(
  p_from      date,
  p_to        date,
  p_sheet     text,
  p_category  text default null,
  p_time_from time default null,
  p_time_to   time default null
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
  group by 1
  order by 2 desc;
end;
$$;

-- CONTRACT holds department names, EXECUTIVE holds department codes. They are
-- not reconciled here: a code is shown as a code until someone supplies the
-- mapping, rather than being dressed up as a name.
create function public.get_role_departments(
  p_from      date,
  p_to        date,
  p_sheet     text,
  p_category  text default null,
  p_time_from time default null,
  p_time_to   time default null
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
  group by 1
  order by 2 desc;
end;
$$;

-- An index that matches the new predicate: the date range narrows first, the
-- time window then filters within it.
create index if not exists punch_events_date_time_idx
  on punch_events (punch_date, punch_time);

revoke all on function app.time_in_window(time, time, time) from public, anon;
revoke all on function public.get_punch_roles(date, date, time, time) from public, anon;
revoke all on function public.get_role_members(date, date, text, text, time, time) from public, anon;
revoke all on function public.get_punch_trend(date, date, text, text, time, time) from public, anon;
revoke all on function public.get_role_doors(date, date, text, text, time, time) from public, anon;
revoke all on function public.get_role_departments(date, date, text, text, time, time) from public, anon;

grant execute on function app.time_in_window(time, time, time) to authenticated;
grant execute on function public.get_punch_roles(date, date, time, time) to authenticated;
grant execute on function public.get_role_members(date, date, text, text, time, time) to authenticated;
grant execute on function public.get_punch_trend(date, date, text, text, time, time) to authenticated;
grant execute on function public.get_role_doors(date, date, text, text, time, time) to authenticated;
grant execute on function public.get_role_departments(date, date, text, text, time, time) to authenticated;
