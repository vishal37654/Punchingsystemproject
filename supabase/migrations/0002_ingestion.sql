-- Milestone 1 — ingestion bookkeeping (PRD 10.2). The Apps Script job writes
-- here; idempotency depends on these constraints, not on application logic.

-- One row per Gmail message/attachment pair that was considered. The unique
-- constraint is what makes re-running the daily job safe (MAIL-06, MAIL-07).
create table email_imports (
  id               uuid primary key default gen_random_uuid(),
  gmail_message_id text not null,
  attachment_id    text not null,
  attachment_name  text,
  sender           text,
  subject          text,
  received_at      timestamptz,
  status           text not null default 'PENDING' check (
    status in ('PENDING', 'PROCESSING', 'COMPLETED', 'FAILED', 'SKIPPED')
  ),
  skip_reason      text,
  started_at       timestamptz,
  completed_at     timestamptz,
  error_message    text,
  created_at       timestamptz not null default now(),
  unique (gmail_message_id, attachment_id)
);

create index email_imports_status_received_idx on email_imports (status, received_at desc);

-- One row per attempted workbook import. file_sha256 is recorded for duplicate
-- file detection and reconciliation. It is deliberately NOT unique: the spec
-- requires a reviewed duplicate-file policy before identical bytes are treated
-- as the same batch (PRD 10.2).
create table import_batches (
  id                     uuid primary key default gen_random_uuid(),
  email_import_id        uuid references email_imports (id) on delete set null,
  source_filename        text,
  file_sha256            text,
  schema_version         text not null,
  status                 text not null default 'PENDING' check (
    status in ('PENDING', 'VALIDATING', 'IMPORTING', 'COMPLETED', 'FAILED', 'QUARANTINED')
  ),
  contract_rows_total    integer not null default 0 check (contract_rows_total >= 0),
  contract_rows_accepted integer not null default 0 check (contract_rows_accepted >= 0),
  executive_rows_total   integer not null default 0 check (executive_rows_total >= 0),
  executive_rows_accepted integer not null default 0 check (executive_rows_accepted >= 0),
  rows_rejected          integer not null default 0 check (rows_rejected >= 0),
  rows_blank             integer not null default 0 check (rows_blank >= 0),
  started_by             uuid references profiles (id),
  created_at             timestamptz not null default now(),
  completed_at           timestamptz
);

create index import_batches_status_idx on import_batches (status, created_at desc);
create index import_batches_sha_idx on import_batches (file_sha256);

-- Reconciliation: accepted + rejected + blank can never exceed what was read.
alter table import_batches
  add constraint import_batches_reconcile
  check (
    contract_rows_accepted <= contract_rows_total
    and executive_rows_accepted <= executive_rows_total
    and rows_rejected + rows_blank + contract_rows_accepted + executive_rows_accepted
        <= contract_rows_total + executive_rows_total
  );

-- One row per scheduled or manual run of the daily job, successful or not.
create table automation_runs (
  id                uuid primary key default gen_random_uuid(),
  trigger_source    text not null default 'SCHEDULE' check (trigger_source in ('SCHEDULE', 'MANUAL')),
  triggered_by      uuid references profiles (id),
  started_at        timestamptz not null default now(),
  completed_at      timestamptz,
  status            text not null default 'RUNNING' check (
    status in ('RUNNING', 'SUCCESS', 'PARTIAL', 'FAILED', 'QUOTA_EXCEEDED')
  ),
  messages_scanned  integer not null default 0,
  attachments_found integer not null default 0,
  imports_completed integer not null default 0,
  error_summary     text,
  runtime_ms        integer
);

create index automation_runs_started_idx on automation_runs (started_at desc);

-- Row-level rejections. One row per rejected source row, with the source row
-- number so an administrator can find it in the original workbook (XLS-09).
create table processing_errors (
  id                uuid primary key default gen_random_uuid(),
  import_batch_id   uuid not null references import_batches (id) on delete cascade,
  source_sheet      text check (source_sheet in ('CONTRACT', 'EXECUTIVE')),
  source_row_number integer,
  error_code        text not null,
  error_message     text not null,
  created_at        timestamptz not null default now()
);

create index processing_errors_batch_idx on processing_errors (import_batch_id);
