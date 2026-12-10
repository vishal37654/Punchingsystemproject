-- Unique employees now counts distinct source identifiers.
--
-- The employee layer existed to unify one person across worksheets: a punch
-- counted toward a person only after someone mapped its identifier to an
-- employees row. That left 452 identifiers needing a manual decision before
-- any per-person number appeared, and the owner has decided not to run that
-- step.
--
-- The cost of dropping it, stated plainly: if one person holds two identifiers
-- they now count as two people. The two worksheets share zero identifier
-- values, so within this data nothing double counts across sheets, but a
-- person issued a new code would.
--
-- The mapping tables and apply_employee_mappings are left in place and unused,
-- rather than dropped. Nothing depends on them, and restoring the mapped count
-- is one more migration if a per-person figure ever has to be exact.
--
-- unmapped_source_employees stays in the result for signature compatibility
-- and is always zero; the tile that showed it is gone from the UI.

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
