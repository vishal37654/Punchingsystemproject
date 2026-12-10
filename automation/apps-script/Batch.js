/**
 * Turns a parsed workbook into the payloads written to Supabase.
 *
 * Pure, like Parse.js. Hashing is injected rather than imported so the same
 * code runs under Apps Script (Utilities.computeDigest) and under Node
 * (crypto), and so the hash algorithm is visible at the call site instead of
 * buried here.
 *
 * Nothing in this file talks to the network. The transport lives in
 * SupabaseClient, which is not written yet.
 */

/* global parseSourceDate */
if (typeof require !== 'undefined' && typeof parseSourceDate === 'undefined') {
  var parseSourceDate = require('./Normalize.js').parseSourceDate;
}

/** Columns of contract_punch_raw, less the ones the database fills in. */
var CONTRACT_COLUMNS = [
  'source_row_number', 'sr_no', 'card_number', 'employee_code', 'custom_employee_no',
  'employee_name', 'department', 'category', 'contractor', 'swipe_date', 'swipe_time',
  'door', 'source_record_hash'
];

/** Columns of executive_punch_raw, less the ones the database fills in. */
var EXECUTIVE_COLUMNS = [
  'source_row_number', 'punch_date', 'version', 'employee_no', 'old_employee_no',
  'employee_name', 'dept_code', 'start_time', 'process_date', 'process_status',
  'punch_type_code', 'clock_no', 'punched_at_pa', 'punch_type_description',
  'source_record_hash'
];

var COLUMNS_BY_SHEET = { CONTRACT: CONTRACT_COLUMNS, EXECUTIVE: EXECUTIVE_COLUMNS };

/**
 * Renders a value for JSON transport.
 *
 * An empty string becomes null: Postgres would store '' as a real value, and an
 * absent source cell is not the same as a blank one. A Date becomes an ISO
 * string so timestamptz columns accept it.
 */
function forTransport(value) {
  if (value === undefined || value === null) return null;
  if (value instanceof Date) return isNaN(value.getTime()) ? null : value.toISOString();
  if (typeof value === 'string' && value.trim() === '') return null;
  return value;
}

/**
 * Builds the row payload for one raw table, applying the hash and dropping
 * fields that belong to the parser rather than the table.
 */
function buildRows(parsedSheet, hashFn) {
  var columns = COLUMNS_BY_SHEET[parsedSheet.sourceSheet];
  if (!columns) throw new Error('Unknown source sheet: ' + parsedSheet.sourceSheet);

  var rows = [];
  for (var i = 0; i < parsedSheet.records.length; i++) {
    var record = parsedSheet.records[i];
    var hash = hashFn(record.canonical_record_string);
    if (!hash) throw new Error('hashFn returned no value for row ' + record.source_row_number);

    var row = {};
    for (var c = 0; c < columns.length; c++) {
      var column = columns[c];
      row[column] = column === 'source_record_hash' ? hash : forTransport(record[column]);
    }

    // process_date is a source processing timestamp of unconfirmed format. A
    // value that cannot be read is carried as null rather than failing the row,
    // because it is not part of the punch event.
    if (hasColumn(columns, 'process_date') && row.process_date !== null && !(typeof row.process_date === 'string' && row.process_date.indexOf('T') > -1)) {
      var asDate = parseSourceDate(record.process_date);
      row.process_date = asDate === null ? null : asDate;
    }

    rows.push(row);
  }
  return rows;
}

function hasColumn(columns, name) {
  for (var i = 0; i < columns.length; i++) if (columns[i] === name) return true;
  return false;
}

/**
 * Builds the complete payload for one workbook.
 *
 * `context` carries the identity of the email and file this batch came from.
 * gmailMessageId and attachmentId are what make a repeat run a no-op: the
 * email_imports unique constraint rejects the second attempt.
 *
 * `context.source === 'MANUAL'` covers a workbook a person uploaded in the
 * browser. There is no email to key on, so email_import comes back null and
 * the returned batch is the only bookkeeping; import_batches.email_import_id
 * is nullable precisely for this. Idempotency then rests on file_sha256, which
 * is deliberately not unique, so a repeat upload is a decision for a human
 * rather than a constraint violation (PRD 10.2).
 *
 * Throws if the row counts do not reconcile. A batch whose numbers do not add
 * up must not be written: a silently wrong total is worse than a failed import.
 */
function buildImportPayload(parsedWorkbook, context, hashFn) {
  var isManual = Boolean(context) && context.source === 'MANUAL';
  if (!context || (!isManual && (!context.gmailMessageId || !context.attachmentId))) {
    throw new Error('context.gmailMessageId and context.attachmentId are required for idempotency');
  }
  if (typeof hashFn !== 'function') throw new Error('hashFn is required');

  var contract = parsedWorkbook.sheets.CONTRACT;
  var executive = parsedWorkbook.sheets.EXECUTIVE;

  var contractCounts = contract ? contract.counts : { total: 0, accepted: 0, rejected: 0, blank: 0 };
  var executiveCounts = executive ? executive.counts : { total: 0, accepted: 0, rejected: 0, blank: 0 };

  assertReconciles('CONTRACT', contractCounts);
  assertReconciles('EXECUTIVE', executiveCounts);

  var errors = [];
  collectErrors(errors, contract, 'CONTRACT');
  collectErrors(errors, executive, 'EXECUTIVE');

  return {
    email_import: isManual ? null : {
      gmail_message_id: context.gmailMessageId,
      attachment_id: context.attachmentId,
      attachment_name: forTransport(context.attachmentName),
      sender: forTransport(context.sender),
      subject: forTransport(context.subject),
      received_at: forTransport(context.receivedAt)
    },
    import_batch: {
      source_filename: forTransport(context.attachmentName),
      file_sha256: forTransport(context.fileSha256),
      schema_version: parsedWorkbook.schemaVersion,
      contract_rows_total: contractCounts.total,
      contract_rows_accepted: contractCounts.accepted,
      executive_rows_total: executiveCounts.total,
      executive_rows_accepted: executiveCounts.accepted,
      rows_rejected: contractCounts.rejected + executiveCounts.rejected,
      rows_blank: contractCounts.blank + executiveCounts.blank
    },
    contract_rows: contract ? buildRows(contract, hashFn) : [],
    executive_rows: executive ? buildRows(executive, hashFn) : [],
    processing_errors: errors
  };
}

function assertReconciles(sheetName, counts) {
  var sum = counts.accepted + counts.rejected + counts.blank;
  if (sum !== counts.total) {
    throw new Error(
      sheetName + ' counts do not reconcile: accepted ' + counts.accepted +
      ' + rejected ' + counts.rejected + ' + blank ' + counts.blank +
      ' = ' + sum + ', expected total ' + counts.total
    );
  }
}

function collectErrors(target, parsedSheet, sheetName) {
  if (!parsedSheet) return;

  for (var e = 0; e < parsedSheet.errors.length; e++) {
    target.push({
      source_sheet: sheetName,
      source_row_number: null,
      error_code: parsedSheet.errors[e].error_code,
      error_message: parsedSheet.errors[e].error_message
    });
  }

  for (var r = 0; r < parsedSheet.rejected.length; r++) {
    var rejection = parsedSheet.rejected[r];
    target.push({
      source_sheet: sheetName,
      source_row_number: rejection.source_row_number,
      error_code: rejection.error_code,
      error_message: rejection.error_message
    });
  }
}

/**
 * Splits rows into chunks for batched inserts.
 *
 * Apps Script allows roughly six minutes per execution, so rows go up in
 * batches rather than one request each. The size is a parameter because the
 * right value depends on row width and the real workbook, which has not been
 * measured yet.
 */
function chunk(rows, size) {
  // `size || 500` would turn a caller's 0 into 500 silently, so an explicit
  // value is distinguished from an absent one.
  var limit = (size === undefined || size === null) ? 500 : size;
  if (typeof limit !== 'number' || !isFinite(limit) || Math.floor(limit) < 1) {
    throw new Error('chunk size must be a whole number of at least 1, got ' + size);
  }
  limit = Math.floor(limit);

  var out = [];
  for (var i = 0; i < rows.length; i += limit) out.push(rows.slice(i, i + limit));
  return out;
}

/**
 * Describes what a payload would write, for the import log and for an
 * administrator reading the run before trusting it.
 */
function summarizePayload(payload) {
  return {
    schema_version: payload.import_batch.schema_version,
    contract: {
      total: payload.import_batch.contract_rows_total,
      accepted: payload.import_batch.contract_rows_accepted,
      rows_to_write: payload.contract_rows.length
    },
    executive: {
      total: payload.import_batch.executive_rows_total,
      accepted: payload.import_batch.executive_rows_accepted,
      rows_to_write: payload.executive_rows.length
    },
    rejected: payload.import_batch.rows_rejected,
    blank: payload.import_batch.rows_blank,
    error_count: payload.processing_errors.length
  };
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    CONTRACT_COLUMNS: CONTRACT_COLUMNS,
    EXECUTIVE_COLUMNS: EXECUTIVE_COLUMNS,
    buildImportPayload: buildImportPayload,
    buildRows: buildRows,
    chunk: chunk,
    summarizePayload: summarizePayload
  };
}
