-- Employee mapping: turning source identifiers into people.
--
-- Three parts, and one schema change that the first two depend on.
--
-- punch_events records which identifier value identified a row, but not which
-- column it came from. employee_source_identifiers needs that: a mapping is
-- (source_sheet, identifier_type, identifier_value). Without the type the UI
-- would have to guess which column a value belongs to, and guessing at
-- identity is exactly what must not happen here. So the type is recorded at
-- normalization time, mirroring the same precedence.

alter table punch_events
  add column source_identifier_type text check (
    source_identifier_type in (
      'EMPLOYEE_CODE', 'CUSTOM_EMPLOYEE_NO', 'CARD_NUMBER',
      'EMPLOYEE_NO', 'OLD_EMPLOYEE_NO', 'CLOCK_NO'
    )
  );

-- Backfill what is already imported, reading the raw rows the events came from.
-- The CASE mirrors the coalesce in normalize_import_batch exactly; if one ever
-- changes, the other has to change with it.
update punch_events pe
set source_identifier_type = case
      when r.employee_code is not null then 'EMPLOYEE_CODE'
      when r.custom_employee_no is not null then 'CUSTOM_EMPLOYEE_NO'
      else 'CARD_NUMBER'
    end
from contract_punch_raw r
where pe.source_sheet = 'CONTRACT' and pe.source_record_id = r.id;

update punch_events pe
set source_identifier_type = case
      when r.employee_no is not null then 'EMPLOYEE_NO'
      else 'OLD_EMPLOYEE_NO'
    end
from executive_punch_raw r
where pe.source_sheet = 'EXECUTIVE' and pe.source_record_id = r.id;

create index punch_events_identifier_idx
  on punch_events (source_sheet, source_identifier_type, source_employee_identifier);

-- ---------------------------------------------------------------------------
-- The worklist.
-- ---------------------------------------------------------------------------
-- security_invoker so the caller's RLS on punch_events applies. Without it the
-- view would read as its owner and hand every authenticated user the full list
-- regardless of permission.
create view unmapped_source_identifiers
with (security_invoker = true) as
select
  pe.source_sheet,
  pe.source_identifier_type,
  pe.source_employee_identifier as identifier_value,
  count(*)::integer              as punch_count,
  min(pe.punch_date)             as first_seen,
  max(pe.punch_date)             as last_seen,
  -- Names and departments as they appeared in the source. Several values mean
  -- the same identifier arrived under different names, which is a reason for a
  -- human to look, not a reason to pick one.
  array_agg(distinct pe.employee_name_snapshot)
    filter (where pe.employee_name_snapshot is not null) as names,
  array_agg(distinct pe.department_snapshot)
    filter (where pe.department_snapshot is not null)    as departments,
  array_agg(distinct pe.contractor_snapshot)
    filter (where pe.contractor_snapshot is not null)    as contractors
from punch_events pe
where pe.employee_id is null
group by pe.source_sheet, pe.source_identifier_type, pe.source_employee_identifier;

revoke all on unmapped_source_identifiers from public, anon;
grant select on unmapped_source_identifiers to authenticated;

-- ---------------------------------------------------------------------------
-- Applying mappings to rows that are already imported.
-- ---------------------------------------------------------------------------
-- normalize_import_batch resolves employee_id at import time, so a mapping
-- made afterwards would change nothing visible without this. Only rows that
-- are still unmapped are touched: an event already attached to an employee is
-- history and is not silently reassigned.
--
-- SECURITY DEFINER because punch_events has no user-facing update policy, and
-- it should not get one: this is the only sanctioned way a browser changes a
-- punch row, and it can only ever fill in a null.
create or replace function public.apply_employee_mappings()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_updated integer;
begin
  if not app.has_permission('mappings.manage') then
    raise exception 'permission denied: mappings.manage' using errcode = '42501';
  end if;

  update public.punch_events pe
  set employee_id = m.employee_id
  from (
    -- An identifier that resolves to more than one employee is left alone. A
    -- conflict is for a person to settle, not for this to average out.
    select e.source_sheet, e.identifier_type, e.identifier_value,
           (array_agg(distinct e.employee_id))[1] as employee_id
    from public.employee_source_identifiers e
    where e.mapping_status = 'MAPPED' and e.employee_id is not null
    group by e.source_sheet, e.identifier_type, e.identifier_value
    having count(distinct e.employee_id) = 1
  ) m
  where pe.employee_id is null
    and pe.source_sheet = m.source_sheet
    and pe.source_identifier_type = m.identifier_type
    and pe.source_employee_identifier = m.identifier_value;

  get diagnostics v_updated = row_count;
  return v_updated;
end;
$$;

revoke all on function public.apply_employee_mappings() from public, anon;
grant execute on function public.apply_employee_mappings() to authenticated;
