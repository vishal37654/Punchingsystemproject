-- Departments within a role.
--
-- get_role_doors covers where CONTRACT punches happen, but the EXECUTIVE sheet
-- has no Door column, so that chart has nothing to show for it. Department is
-- the one breakdown both worksheets carry, which makes it the comparison that
-- works everywhere.
--
-- CONTRACT holds department names, EXECUTIVE holds department codes. They are
-- not reconciled here: a code is shown as a code until someone supplies the
-- mapping, rather than being dressed up as a name.

create or replace function public.get_role_departments(
  p_from     date,
  p_to       date,
  p_sheet    text,
  p_category text default null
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
  group by 1
  order by 2 desc;
end;
$$;

revoke all on function public.get_role_departments(date, date, text, text) from public, anon;
grant execute on function public.get_role_departments(date, date, text, text) to authenticated;
