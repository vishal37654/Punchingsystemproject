-- Manual workbook upload from the browser.
--
-- The PRD's only ingestion path is the scheduled Apps Script job, which writes
-- under the service role and so bypasses RLS entirely. That path is blocked on
-- the open questions in PRD 19 (sender, subject rule, body markers), and the
-- system has to be usable before they are answered, so an administrator can
-- upload the workbook directly in the browser instead.
--
-- A browser writes as `authenticated`, which means these tables need real
-- insert policies for the first time. Scope is deliberately narrow:
--
--   * `imports.retry` gates it. That code already means "may cause an import to
--     happen" and is held by ADMIN and SUPER_ADMIN only, so no new permission
--     code is invented outside PRD 4.2.
--   * Insert only. Nothing here grants update or delete on punch rows: a
--     mistaken import is corrected by a reviewed decision, not by a user
--     quietly editing rows (PRD 10.5).
--   * A batch must be attributed to the uploader. `started_by = auth.uid()`
--     in the check means a user cannot file a batch under someone else's name
--     while the audit trail says otherwise.

create policy import_batches_insert_manual on import_batches
  for insert to authenticated
  with check (
    app.has_permission('imports.retry')
    and started_by = (select auth.uid())
    -- Manual uploads have no email behind them. A browser client must not be
    -- able to attach a batch to an email_imports row the Gmail path owns.
    and email_import_id is null
  );

-- The uploader moves its own batch from IMPORTING to COMPLETED or FAILED once
-- the rows are in. Confined to batches that user started, so one administrator
-- cannot rewrite the outcome of another's import, nor of a Gmail batch.
create policy import_batches_update_own on import_batches
  for update to authenticated
  using (app.has_permission('imports.retry') and started_by = (select auth.uid()))
  with check (app.has_permission('imports.retry') and started_by = (select auth.uid()));

-- Raw rows are only ever insertable against a batch the user started and has
-- not yet completed. The subquery is what stops a client with the permission
-- from appending rows to a finished or Gmail-owned batch.
create policy contract_punch_raw_insert_manual on contract_punch_raw
  for insert to authenticated
  with check (
    app.has_permission('imports.retry')
    and exists (
      select 1 from import_batches b
      where b.id = contract_punch_raw.import_batch_id
        and b.started_by = (select auth.uid())
        and b.status in ('PENDING', 'VALIDATING', 'IMPORTING')
    )
  );

create policy executive_punch_raw_insert_manual on executive_punch_raw
  for insert to authenticated
  with check (
    app.has_permission('imports.retry')
    and exists (
      select 1 from import_batches b
      where b.id = executive_punch_raw.import_batch_id
        and b.started_by = (select auth.uid())
        and b.status in ('PENDING', 'VALIDATING', 'IMPORTING')
    )
  );

create policy processing_errors_insert_manual on processing_errors
  for insert to authenticated
  with check (
    app.has_permission('imports.retry')
    and exists (
      select 1 from import_batches b
      where b.id = processing_errors.import_batch_id
        and b.started_by = (select auth.uid())
        and b.status in ('PENDING', 'VALIDATING', 'IMPORTING')
    )
  );

-- An uploader needs to read back the batch it just created to show counts and
-- to warn when the same bytes were imported before. imports.view is held by
-- every role that has imports.retry, but say it explicitly rather than rely on
-- that staying true.
create policy import_batches_select_own on import_batches
  for select to authenticated
  using (started_by = (select auth.uid()));

-- The raw-table insert policies read import_batches. A policy's subquery runs
-- as the querying user, so without this the EXISTS silently returns no rows
-- under RLS and every insert fails. Keep these two facts together.
