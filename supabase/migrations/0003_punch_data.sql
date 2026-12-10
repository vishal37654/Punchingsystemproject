-- Milestone 1 — raw source tables and the normalized analytics layer (PRD 10.3).
--
-- Two raw tables, one per worksheet. They are never merged: the sheets have
-- different schemas and different attribute coverage, and every report must be
-- able to state which source a number came from.

-- CONTRACT LIST. Headers are on row 2 of the workbook; row 1 is blank.
create table contract_punch_raw (
  id                 uuid primary key default gen_random_uuid(),
  import_batch_id    uuid not null references import_batches (id) on delete cascade,
  source_row_number  integer not null,
  sr_no              text,
  card_number        text,
  employee_code      text,
  custom_employee_no text,
  employee_name      text,
  department         text,
  category           text,
  contractor         text,
  swipe_date         date not null,
  swipe_time         time,
  door               text,
  source_record_hash text not null,
  created_at         timestamptz not null default now(),
  unique (import_batch_id, source_row_number)
);

create index contract_punch_raw_employee_idx on contract_punch_raw (employee_code, swipe_date);
create index contract_punch_raw_hash_idx on contract_punch_raw (source_record_hash);

-- EXECUTIVES ASSOCIATES APPRENTIC.
--
-- The worksheet has two columns both literally named "Punch Type" (source
-- columns J and M). They are resolved by column position into two distinct
-- fields here; neither may overwrite the other (XLS-03).
--
-- start_time, punch_type_code, clock_no and punched_at_pa have unconfirmed
-- business meaning (PRD 19). They are stored verbatim and must not be treated
-- as verified punch events until the source owner confirms them.
create table executive_punch_raw (
  id                     uuid primary key default gen_random_uuid(),
  import_batch_id        uuid not null references import_batches (id) on delete cascade,
  source_row_number      integer not null,
  punch_date             date not null,
  version                text,
  employee_no            text,
  old_employee_no        text,
  employee_name          text,
  dept_code              text,
  start_time             time,
  process_date           timestamptz,
  process_status         text,
  punch_type_code        text,          -- source column J
  clock_no               text,
  punched_at_pa          text,
  punch_type_description text,          -- source column M
  source_record_hash     text not null,
  created_at             timestamptz not null default now(),
  unique (import_batch_id, source_row_number)
);

create index executive_punch_raw_employee_idx on executive_punch_raw (employee_no, punch_date);
create index executive_punch_raw_hash_idx on executive_punch_raw (source_record_hash);

-- Normalized analytics layer. Snapshot columns preserve the source text as it
-- was on the day of import; the nullable foreign keys carry the current mapping.
-- Both are needed: mappings change, history must not.
create table punch_events (
  id                        uuid primary key default gen_random_uuid(),
  source_sheet              text not null check (source_sheet in ('CONTRACT', 'EXECUTIVE')),
  source_record_id          uuid not null,
  import_batch_id           uuid not null references import_batches (id) on delete cascade,
  employee_id               uuid references employees (id) on delete set null,
  source_employee_identifier text not null,
  employee_name_snapshot    text,
  department_id             uuid references departments (id) on delete set null,
  department_snapshot       text,
  contractor_id             uuid references contractors (id) on delete set null,
  contractor_snapshot       text,
  canteen_location_id       uuid references canteen_locations (id) on delete set null,
  location_snapshot         text,
  punch_date                date not null,
  punch_time                time,
  event_timestamp           timestamptz,
  -- CONFIRMED only once the business owner has approved what the source field
  -- means. First/last-punch analysis must filter on this (ANA-09).
  event_semantics_status    text not null default 'UNCONFIRMED' check (
    event_semantics_status in ('CONFIRMED', 'UNCONFIRMED')
  ),
  duplicate_status          text not null default 'NONE' check (
    duplicate_status in ('NONE', 'CANDIDATE', 'CONFIRMED_DUPLICATE', 'CONFIRMED_DISTINCT')
  ),
  source_record_hash        text not null,
  created_at                timestamptz not null default now(),
  unique (source_sheet, source_record_id)
);

create index punch_events_date_idx on punch_events (punch_date);
create index punch_events_employee_date_idx on punch_events (employee_id, punch_date);
create index punch_events_department_date_idx on punch_events (department_id, punch_date);
create index punch_events_contractor_date_idx on punch_events (contractor_id, punch_date);
create index punch_events_location_date_idx on punch_events (canteen_location_id, punch_date);
create index punch_events_batch_idx on punch_events (import_batch_id);
create index punch_events_duplicate_idx on punch_events (duplicate_status)
  where duplicate_status = 'CANDIDATE';
create index punch_events_unmapped_idx on punch_events (source_sheet, source_employee_identifier)
  where employee_id is null;

-- Duplicates are flagged and reviewed, never deleted automatically in v1.
create table duplicate_reviews (
  id                 uuid primary key default gen_random_uuid(),
  punch_event_id     uuid not null references punch_events (id) on delete cascade,
  candidate_group_id uuid not null,
  review_status      text not null default 'PENDING' check (
    review_status in ('PENDING', 'REVIEWED')
  ),
  decision           text check (decision in ('DUPLICATE', 'DISTINCT')),
  review_reason      text,
  reviewed_by        uuid references profiles (id),
  reviewed_at        timestamptz,
  created_at         timestamptz not null default now(),
  unique (punch_event_id)
);

-- A reviewed row must record who decided, what they decided and why.
alter table duplicate_reviews
  add constraint duplicate_reviews_decision_audited
  check (
    review_status = 'PENDING'
    or (decision is not null and reviewed_by is not null and reviewed_at is not null)
  );

create index duplicate_reviews_group_idx on duplicate_reviews (candidate_group_id);
create index duplicate_reviews_pending_idx on duplicate_reviews (review_status)
  where review_status = 'PENDING';

-- Audit trail (PRD 10.4). Never place secrets or full employee records in
-- details; store identifiers and the changed field names only.
create table audit_logs (
  id            uuid primary key default gen_random_uuid(),
  actor_user_id uuid references profiles (id) on delete set null,
  action        text not null,
  entity_type   text not null,
  entity_id     text,
  details       jsonb not null default '{}'::jsonb,
  created_at    timestamptz not null default now()
);

create index audit_logs_created_idx on audit_logs (created_at desc);
create index audit_logs_actor_idx on audit_logs (actor_user_id, created_at desc);
create index audit_logs_entity_idx on audit_logs (entity_type, entity_id);
