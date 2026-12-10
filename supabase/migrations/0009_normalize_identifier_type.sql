-- normalize_import_batch now records which column supplied the identifier.
--
-- 0008 added punch_events.source_identifier_type and backfilled the rows that
-- were already imported, but the function itself still had to be replaced, or
-- the next import would write null into the column the mapping work depends
-- on. 0007 is left exactly as it was applied: a migration that has run is a
-- record of what happened, not a file to edit.
--
-- Everything else is unchanged from 0007, including what this still refuses to
-- decide while PRD 19 is open.

create or replace function public.normalize_import_batch(p_batch_id uuid)
returns table (contract_events integer, executive_events integer, unmapped integer)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_contract integer := 0;
  v_executive integer := 0;
  v_unmapped integer := 0;
begin
  if not app.has_permission('imports.retry') then
    raise exception 'permission denied: imports.retry' using errcode = '42501';
  end if;

  if not exists (select 1 from public.import_batches b where b.id = p_batch_id) then
    raise exception 'no import batch %', p_batch_id using errcode = 'P0002';
  end if;

  -- CONTRACT LIST. Has Contractor and Door; the EXECUTIVE sheet has neither,
  -- and that missing dimension is never synthesized.
  insert into public.punch_events (
    source_sheet, source_record_id, import_batch_id,
    employee_id, source_employee_identifier, source_identifier_type, employee_name_snapshot,
    department_snapshot, contractor_snapshot,
    canteen_location_id, location_snapshot,
    punch_date, punch_time, event_timestamp, source_record_hash
  )
  select
    'CONTRACT', r.id, r.import_batch_id,
    m.employee_id,
    coalesce(r.employee_code, r.custom_employee_no, r.card_number),
    -- Which column supplied the identifier. Mirrors the coalesce directly
    -- above; if one changes the other has to change with it.
    case
      when r.employee_code is not null then 'EMPLOYEE_CODE'
      when r.custom_employee_no is not null then 'CUSTOM_EMPLOYEE_NO'
      else 'CARD_NUMBER'
    end,
    r.employee_name,
    r.department, r.contractor,
    c.id, r.door,
    r.swipe_date, r.swipe_time,
    case when r.swipe_time is not null
      then (r.swipe_date + r.swipe_time) at time zone 'Asia/Kolkata'
    end,
    r.source_record_hash
  from public.contract_punch_raw r
  left join lateral (
    -- One mapped employee: use it. None or several: leave null, so the row
    -- stays visible as unmapped instead of being attached to a guess.
    select case
             when count(distinct e.employee_id) = 1
             then (array_agg(distinct e.employee_id))[1]
           end as employee_id
    from public.employee_source_identifiers e
    where e.source_sheet = 'CONTRACT'
      and e.mapping_status = 'MAPPED'
      and e.employee_id is not null
      and e.identifier_value in (r.employee_code, r.custom_employee_no, r.card_number)
  ) m on true
  left join public.canteen_locations c
    on c.source_door_value = r.door and c.is_approved and c.is_active
  where r.import_batch_id = p_batch_id
  on conflict (source_sheet, source_record_id) do nothing;

  get diagnostics v_contract = row_count;

  -- EXECUTIVES ASSOCIATES APPRENTIC. No Contractor, no Door: those stay null
  -- rather than being filled from somewhere else.
  insert into public.punch_events (
    source_sheet, source_record_id, import_batch_id,
    employee_id, source_employee_identifier, source_identifier_type, employee_name_snapshot,
    department_snapshot,
    punch_date, punch_time, event_timestamp, source_record_hash
  )
  select
    'EXECUTIVE', r.id, r.import_batch_id,
    m.employee_id,
    coalesce(r.employee_no, r.old_employee_no),
    case
      when r.employee_no is not null then 'EMPLOYEE_NO'
      else 'OLD_EMPLOYEE_NO'
    end,
    r.employee_name,
    r.dept_code,
    r.punch_date, r.start_time,
    case when r.start_time is not null
      then (r.punch_date + r.start_time) at time zone 'Asia/Kolkata'
    end,
    r.source_record_hash
  from public.executive_punch_raw r
  left join lateral (
    select case
             when count(distinct e.employee_id) = 1
             then (array_agg(distinct e.employee_id))[1]
           end as employee_id
    from public.employee_source_identifiers e
    where e.source_sheet = 'EXECUTIVE'
      and e.mapping_status = 'MAPPED'
      and e.employee_id is not null
      and e.identifier_value in (r.employee_no, r.old_employee_no)
  ) m on true
  where r.import_batch_id = p_batch_id
  on conflict (source_sheet, source_record_id) do nothing;

  get diagnostics v_executive = row_count;

  select count(*) into v_unmapped
  from public.punch_events pe
  where pe.import_batch_id = p_batch_id and pe.employee_id is null;

  return query select v_contract, v_executive, v_unmapped;
end;
$$;

revoke all on function public.normalize_import_batch(uuid) from public, anon;
grant execute on function public.normalize_import_batch(uuid) to authenticated;
