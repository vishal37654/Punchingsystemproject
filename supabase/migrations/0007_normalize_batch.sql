-- Raw rows to punch_events: the second of the three layers.
--
-- Without this an import writes contract_punch_raw and executive_punch_raw and
-- every analytic stays at zero, because get_dashboard_summary reads
-- punch_events. The raw tables stay exactly as imported; nothing here edits
-- them, and they remain separately addressable so a report can say which
-- worksheet a number came from.
--
-- What this deliberately does NOT do, because PRD 19 has not been answered:
--
--   * It does not decide which identifier is authoritative. It uses the
--     parser's own precedence - the first identifier field that is present -
--     so the two layers cannot disagree about which value identified a row.
--   * It does not match employees by name, ever. employee_id comes only from
--     an approved employee_source_identifiers mapping, and an identifier that
--     resolves to more than one employee is left unmapped rather than guessed.
--   * It does not classify duplicates. duplicate_status stays NONE until the
--     tolerance rule is agreed (PRD 19 Q6).
--   * It does not confirm event semantics. event_semantics_status stays
--     UNCONFIRMED, including for CONTRACT, so first/last-punch analysis has to
--     keep filtering on it (ANA-09). Swipe Time looks like a punch time and
--     Start Time probably is one, but neither has been confirmed by the
--     business owner, and this is not the place to decide that.
--   * It does not create departments or contractors. The snapshot columns hold
--     the source text; the foreign keys wait for the mapping work in a later
--     milestone.
--
-- A Door becomes a canteen only through an approved, active canteen_locations
-- row. An unapproved Door leaves canteen_location_id null and keeps its text
-- in location_snapshot.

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
    employee_id, source_employee_identifier, employee_name_snapshot,
    department_snapshot, contractor_snapshot,
    canteen_location_id, location_snapshot,
    punch_date, punch_time, event_timestamp, source_record_hash
  )
  select
    'CONTRACT', r.id, r.import_batch_id,
    m.employee_id,
    coalesce(r.employee_code, r.custom_employee_no, r.card_number),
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
    employee_id, source_employee_identifier, employee_name_snapshot,
    department_snapshot,
    punch_date, punch_time, event_timestamp, source_record_hash
  )
  select
    'EXECUTIVE', r.id, r.import_batch_id,
    m.employee_id,
    coalesce(r.employee_no, r.old_employee_no),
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
