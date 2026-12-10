-- Milestone 1 — the one analytics RPC the Overview page needs (PRD 11, 9.2).
--
-- security invoker on purpose: RLS on punch_events does the real filtering, and
-- the explicit permission guard below gives a clear error instead of a silent
-- empty result.
create or replace function public.get_dashboard_summary(
  p_from   date,
  p_to     date,
  p_source text default null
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
stable
set search_path = ''
as $$
begin
  if not app.has_permission('dashboard.view') then
    raise exception 'permission denied: dashboard.view'
      using errcode = '42501';
  end if;

  if p_source is not null and p_source not in ('CONTRACT', 'EXECUTIVE') then
    raise exception 'p_source must be CONTRACT, EXECUTIVE or null'
      using errcode = '22023';
  end if;

  if p_from > p_to then
    raise exception 'p_from must not be after p_to'
      using errcode = '22023';
  end if;

  return query
  with scoped as (
    select *
    from public.punch_events pe
    where pe.punch_date between p_from and p_to
      and (p_source is null or pe.source_sheet = p_source)
  )
  select
    -- A row count, not a meal count. Confirmed duplicates are still records
    -- and stay in this total; they are reported separately below.
    (select count(*) from scoped),
    (select count(distinct s.employee_id) from scoped s where s.employee_id is not null),
    -- Source identifiers with no canonical mapping. Deliberately excluded from
    -- the unique-employee count rather than guessed at (EMP-05).
    (select count(distinct s.source_employee_identifier) from scoped s where s.employee_id is null),
    (select count(distinct nullif(btrim(s.department_snapshot), '')) from scoped s),
    -- Contractor exists in CONTRACT LIST only; the EXECUTIVES sheet has no
    -- such column, so this is a coverage figure, not a company total.
    (select count(distinct nullif(btrim(s.contractor_snapshot), '')) from scoped s),
    -- Approved Door mappings only. An unmapped Door is not a canteen.
    (select count(distinct s.canteen_location_id) from scoped s where s.canteen_location_id is not null),
    (select count(*) from scoped s where s.duplicate_status = 'CANDIDATE'),
    -- Rejected rows belong to an import batch, not to a punch date, so they are
    -- scoped by when the batch ran.
    (select coalesce(sum(b.rows_rejected), 0)
       from public.import_batches b
      where b.created_at::date between p_from and p_to),
    (select max(b.completed_at)
       from public.import_batches b
      where b.status = 'COMPLETED');
end;
$$;

revoke all on function public.get_dashboard_summary(date, date, text) from public, anon;
grant execute on function public.get_dashboard_summary(date, date, text) to authenticated;

comment on function public.get_dashboard_summary(date, date, text) is
  'Overview KPIs for a date range and optional source worksheet. Row counts and unique-person counts are separate figures and must not be mixed.';
