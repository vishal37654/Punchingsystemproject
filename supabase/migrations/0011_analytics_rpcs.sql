-- Role and person analytics.
--
-- "Role" is Category on CONTRACT LIST: Third Party Contract Labour, CANTEEN,
-- Third Party Contract Executives. punch_events carried department and
-- contractor snapshots but not category, so the dimension was unreachable.
--
-- EXECUTIVES ASSOCIATES APPRENTIC has no category column. Its three roles are
-- named in the worksheet title and nowhere in the data, so that sheet is one
-- role with a null category. It is not split into three by guessing, and the
-- UI says so rather than implying the distinction exists.

alter table punch_events add column category_snapshot text;

update punch_events pe
set category_snapshot = r.category
from contract_punch_raw r
where pe.source_sheet = 'CONTRACT' and pe.source_record_id = r.id;

create index punch_events_category_date_idx
  on punch_events (source_sheet, category_snapshot, punch_date);

-- ---------------------------------------------------------------------------
-- Every function below is security invoker: RLS on punch_events does the
-- filtering. The explicit check only turns a silent empty result into a clear
-- refusal.
-- ---------------------------------------------------------------------------

create or replace function app.assert_can_read_punches()
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not (app.has_permission('analytics.view') or app.has_permission('punch.view')) then
    raise exception 'permission denied: analytics.view' using errcode = '42501';
  end if;
end;
$$;

-- The roles present in a date range, with how much punching each accounts for.
create or replace function public.get_punch_roles(p_from date, p_to date)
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
  group by 1, 2
  order by 3 desc;
end;
$$;

-- The people in one role. p_category is compared with IS NOT DISTINCT FROM so
-- that null - the EXECUTIVE sheet's single role - selects rather than matching
-- nothing, which is what `= null` would silently do.
create or replace function public.get_role_members(
  p_from     date,
  p_to       date,
  p_sheet    text,
  p_category text default null
)
returns table (
  identifier   text,
  employee_name text,
  departments  text,
  punches      bigint,
  days         bigint,
  first_punch  time,
  last_punch   time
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
  group by 1
  order by 4 desc, 1;
end;
$$;

-- Punches per date per hour for one role, or for everyone when p_sheet is null.
-- Returned unpivoted: a day-by-day total and an hour-of-day distribution are
-- both derivable from it, so one round trip serves both charts.
create or replace function public.get_punch_trend(
  p_from     date,
  p_to       date,
  p_sheet    text default null,
  p_category text default null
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
  group by 1, 2
  order by 1, 2;
end;
$$;

-- Where a role punches. CONTRACT LIST only: the EXECUTIVE sheet has no Door
-- column, so it returns nothing rather than a fabricated dimension.
create or replace function public.get_role_doors(
  p_from     date,
  p_to       date,
  p_sheet    text,
  p_category text default null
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
  group by 1
  order by 2 desc;
end;
$$;

revoke all on function app.assert_can_read_punches() from public, anon;
revoke all on function public.get_punch_roles(date, date) from public, anon;
revoke all on function public.get_role_members(date, date, text, text) from public, anon;
revoke all on function public.get_punch_trend(date, date, text, text) from public, anon;
revoke all on function public.get_role_doors(date, date, text, text) from public, anon;

grant execute on function app.assert_can_read_punches() to authenticated;
grant execute on function public.get_punch_roles(date, date) to authenticated;
grant execute on function public.get_role_members(date, date, text, text) to authenticated;
grant execute on function public.get_punch_trend(date, date, text, text) to authenticated;
grant execute on function public.get_role_doors(date, date, text, text) to authenticated;
