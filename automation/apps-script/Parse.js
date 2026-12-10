/**
 * Worksheet parsing and validation for the canteen punching import.
 *
 * Pure: takes a worksheet as a 2D array of cell values and returns records,
 * rejections and counts. Reading the workbook (Drive conversion or an XLSX
 * library) and writing to Supabase happen elsewhere, so all of this is
 * testable with `node --test`.
 *
 * Depends on Normalize.js. Under Apps Script both files share one global
 * scope; under Node the require below resolves it.
 */

/* global normalizeHeader, resolveHeaderKeys, detectHeaderRow, normalizeIdentifier,
   parseSourceDate, parseSourceTime, canonicalRecordString, isBlankRow */
if (typeof require !== 'undefined' && typeof normalizeHeader === 'undefined') {
  var N = require('./Normalize.js');
  var normalizeHeader = N.normalizeHeader;
  var resolveHeaderKeys = N.resolveHeaderKeys;
  var detectHeaderRow = N.detectHeaderRow;
  var normalizeIdentifier = N.normalizeIdentifier;
  var parseSourceDate = N.parseSourceDate;
  var parseSourceTime = N.parseSourceTime;
  var canonicalRecordString = N.canonicalRecordString;
  var isBlankRow = N.isBlankRow;
}

/**
 * Bump this when the expected workbook layout changes. It is stored on every
 * import batch so a later format change can be handled deliberately instead of
 * silently reinterpreting old data.
 */
var SCHEMA_VERSION = '2026-12-01';

/**
 * CONTRACT LIST.
 *
 * The real workbook has a blank row 1 with the headers on row 2, and a blank
 * column A before Sr.No. Columns are therefore located by resolved header name,
 * never by a fixed offset.
 */
var CONTRACT_SPEC = {
  sourceSheet: 'CONTRACT',
  sheetNames: ['CONTRACT LIST'],
  requiredHeaders: [
    'Card Number', 'Employee Code', 'Employee Name', 'Department', 'Swipe Date'
  ],
  // Resolved header key -> record field.
  fields: {
    sr_no: 'sr_no',
    card_number: 'card_number',
    employee_code: 'employee_code',
    employee_no_custom_field_1: 'custom_employee_no',
    employee_name: 'employee_name',
    department: 'department',
    category: 'category',
    contractor: 'contractor',
    swipe_date: 'swipe_date',
    swipe_time: 'swipe_time',
    door: 'door'
  },
  positionalOverrides: null,
  dateField: 'swipe_date',
  timeField: 'swipe_time',
  // Any one of these identifies the employee; at least one must be present.
  identifierFields: ['employee_code', 'custom_employee_no', 'card_number'],
  // Fixed order for the record hash. Never reorder: it would change every hash.
  hashFields: [
    'card_number', 'employee_code', 'custom_employee_no', 'employee_name',
    'department', 'category', 'contractor', 'swipe_date', 'swipe_time', 'door'
  ],
  identifierTextFields: ['card_number', 'employee_code', 'custom_employee_no', 'sr_no']
};

/**
 * EXECUTIVES ASSOCIATES APPRENTIC.
 *
 * Headers are on row 1, unlike the other sheet. Two columns are both named
 * "Punch Type" (source columns J and M, indices 9 and 12); they are separated
 * by position so neither overwrites the other.
 *
 * start_time, punch_type_code, clock_no and punched_at_pa have unconfirmed
 * business meaning (PRD 19). They are carried through verbatim and must not be
 * treated as verified punch events downstream.
 */
var EXECUTIVE_SPEC = {
  sourceSheet: 'EXECUTIVE',
  sheetNames: ['EXECUTIVES ASSOCIATES APPRENTIC'],
  requiredHeaders: ['Punch date', 'Employee No', 'Employee Name'],
  fields: {
    punch_date: 'punch_date',
    version: 'version',
    employee_no: 'employee_no',
    old_emp_no: 'old_employee_no',
    employee_name: 'employee_name',
    dept_code: 'dept_code',
    start_time: 'start_time',
    process_date: 'process_date',
    process_status: 'process_status',
    punch_type_code: 'punch_type_code',
    clock_no: 'clock_no',
    punched_pa: 'punched_at_pa',
    punch_type_description: 'punch_type_description'
  },
  positionalOverrides: { 9: 'punch_type_code', 12: 'punch_type_description' },
  dateField: 'punch_date',
  timeField: 'start_time',
  identifierFields: ['employee_no', 'old_employee_no'],
  hashFields: [
    'punch_date', 'version', 'employee_no', 'old_employee_no', 'employee_name',
    'dept_code', 'start_time', 'process_status', 'punch_type_code', 'clock_no',
    'punched_at_pa', 'punch_type_description'
  ],
  identifierTextFields: ['employee_no', 'old_employee_no', 'clock_no', 'punched_at_pa', 'version']
};

var SPECS = { CONTRACT: CONTRACT_SPEC, EXECUTIVE: EXECUTIVE_SPEC };

/**
 * Checks that a worksheet has a usable header row and every required header.
 * Returns { ok, headerRowIndex, keys, missingHeaders, extraColumns }.
 *
 * A failure here is a workbook-level validation failure: the whole sheet is
 * rejected rather than importing a partial, misaligned result.
 */
function validateSheet(rows, spec) {
  if (!rows || rows.length === 0) {
    return { ok: false, headerRowIndex: -1, keys: [], missingHeaders: spec.requiredHeaders.slice(), extraColumns: [], error: 'EMPTY_SHEET' };
  }

  var headerRowIndex = detectHeaderRow(rows, spec.requiredHeaders, 10);
  if (headerRowIndex === -1) {
    // Report which required headers are absent from the best candidate row, so
    // the error names the missing column instead of just failing.
    var firstNonBlank = 0;
    while (firstNonBlank < rows.length && isBlankRow(rows[firstNonBlank])) firstNonBlank++;
    var present = {};
    if (firstNonBlank < rows.length) {
      for (var c = 0; c < rows[firstNonBlank].length; c++) present[normalizeHeader(rows[firstNonBlank][c])] = true;
    }
    var missing = [];
    for (var i = 0; i < spec.requiredHeaders.length; i++) {
      if (!present[normalizeHeader(spec.requiredHeaders[i])]) missing.push(spec.requiredHeaders[i]);
    }
    return {
      ok: false,
      headerRowIndex: -1,
      keys: [],
      missingHeaders: missing.length > 0 ? missing : spec.requiredHeaders.slice(),
      extraColumns: [],
      error: 'HEADER_ROW_NOT_FOUND'
    };
  }

  var keys = resolveHeaderKeys(rows[headerRowIndex], spec.positionalOverrides);

  var extraColumns = [];
  for (var k = 0; k < keys.length; k++) {
    if (keys[k] !== '' && !Object.prototype.hasOwnProperty.call(spec.fields, keys[k])) {
      extraColumns.push({ index: k, key: keys[k], label: String(rows[headerRowIndex][k]) });
    }
  }

  return { ok: true, headerRowIndex: headerRowIndex, keys: keys, missingHeaders: [], extraColumns: extraColumns, error: null };
}

function reject(sourceRowNumber, code, message) {
  return { source_row_number: sourceRowNumber, error_code: code, error_message: message };
}

/**
 * Parses one worksheet into records, rejections and counts.
 *
 * Returns:
 *   { ok, sourceSheet, schemaVersion, headerRowIndex, extraColumns,
 *     records, rejected, counts: { total, accepted, rejected, blank }, errors }
 *
 * Rules:
 *   * A blank row is counted, not rejected. Source total = accepted + rejected
 *     + blank, which is what the reconciliation check depends on.
 *   * A row missing its date, or carrying an unparseable one, is rejected with
 *     the source row number. Nothing is invented to make a row pass.
 *   * A blank time is accepted as null; a present but unparseable time is
 *     rejected, because a wrong punch time is worse than a missing one.
 *   * source_row_number is 1-based and counts from the top of the worksheet, so
 *     it matches what an administrator sees in Excel.
 */
function parseSheet(rows, spec) {
  var validation = validateSheet(rows, spec);
  var result = {
    ok: validation.ok,
    sourceSheet: spec.sourceSheet,
    schemaVersion: SCHEMA_VERSION,
    headerRowIndex: validation.headerRowIndex,
    extraColumns: validation.extraColumns,
    records: [],
    rejected: [],
    counts: { total: 0, accepted: 0, rejected: 0, blank: 0 },
    errors: []
  };

  if (!validation.ok) {
    result.errors.push({
      error_code: validation.error,
      error_message: validation.error === 'EMPTY_SHEET'
        ? 'Worksheet contains no rows'
        : 'Missing required header(s): ' + validation.missingHeaders.join(', ')
    });
    return result;
  }

  var keys = validation.keys;

  for (var r = validation.headerRowIndex + 1; r < rows.length; r++) {
    var row = rows[r];
    var sourceRowNumber = r + 1;
    result.counts.total++;

    if (isBlankRow(row)) {
      result.counts.blank++;
      continue;
    }

    var record = { source_row_number: sourceRowNumber };
    for (var c = 0; c < keys.length; c++) {
      var field = spec.fields[keys[c]];
      if (!field) continue;
      record[field] = c < row.length ? row[c] : null;
    }

    // Identifiers stay text. Leading zeros are significant and a numeric cell
    // must not lose them.
    for (var t = 0; t < spec.identifierTextFields.length; t++) {
      var tf = spec.identifierTextFields[t];
      if (Object.prototype.hasOwnProperty.call(record, tf)) {
        record[tf] = normalizeIdentifier(record[tf]);
      }
    }

    var rawDate = record[spec.dateField];
    var parsedDate = parseSourceDate(rawDate);
    if (parsedDate === null) {
      result.rejected.push(reject(
        sourceRowNumber,
        rawDate === null || rawDate === undefined || String(rawDate).trim() === ''
          ? 'MISSING_REQUIRED_FIELD'
          : 'UNPARSEABLE_DATE',
        'Could not read ' + spec.dateField + ' from ' + JSON.stringify(describe(rawDate))
      ));
      result.counts.rejected++;
      continue;
    }
    record[spec.dateField] = parsedDate;

    var rawTime = record[spec.timeField];
    if (rawTime === null || rawTime === undefined || String(rawTime).trim() === '') {
      record[spec.timeField] = null;
    } else {
      var parsedTime = parseSourceTime(rawTime);
      if (parsedTime === null) {
        result.rejected.push(reject(
          sourceRowNumber,
          'UNPARSEABLE_TIME',
          'Could not read ' + spec.timeField + ' from ' + JSON.stringify(describe(rawTime))
        ));
        result.counts.rejected++;
        continue;
      }
      record[spec.timeField] = parsedTime;
    }

    var identifier = null;
    for (var idf = 0; idf < spec.identifierFields.length; idf++) {
      var candidate = record[spec.identifierFields[idf]];
      if (candidate !== null && candidate !== undefined && String(candidate).trim() !== '') {
        identifier = normalizeIdentifier(candidate);
        break;
      }
    }
    if (identifier === null) {
      result.rejected.push(reject(
        sourceRowNumber,
        'MISSING_EMPLOYEE_IDENTIFIER',
        'None of ' + spec.identifierFields.join(', ') + ' carried a value'
      ));
      result.counts.rejected++;
      continue;
    }
    record.source_employee_identifier = identifier;

    // Trim remaining text for storage, but only surrounding whitespace.
    for (var key in record) {
      if (typeof record[key] === 'string') record[key] = record[key].replace(/\u00a0/g, ' ').trim();
    }

    var hashValues = [spec.sourceSheet];
    for (var h = 0; h < spec.hashFields.length; h++) {
      var value = record[spec.hashFields[h]];
      hashValues.push(value === undefined ? null : value);
    }
    record.canonical_record_string = canonicalRecordString(hashValues);

    result.records.push(record);
    result.counts.accepted++;
  }

  return result;
}

/** Short, safe rendering of an offending cell for an error message. */
function describe(value) {
  if (value === null || value === undefined) return null;
  if (value instanceof Date) return 'Date(' + value.toISOString() + ')';
  var text = String(value);
  return text.length > 40 ? text.slice(0, 40) + '…' : text;
}

/**
 * Parses a whole workbook, given a map of sheet name to 2D array.
 *
 * Both worksheets are required unless `allowMissingSheets` is set. The two
 * sheets stay separately addressable in the result; they are never merged.
 */
function parseWorkbook(sheets, options) {
  var opts = options || {};
  var output = { ok: true, schemaVersion: SCHEMA_VERSION, sheets: {}, errors: [] };

  var names = ['CONTRACT', 'EXECUTIVE'];
  for (var i = 0; i < names.length; i++) {
    var spec = SPECS[names[i]];
    var rows = findSheet(sheets, spec.sheetNames);

    if (rows === null) {
      output.ok = false;
      output.errors.push({
        error_code: 'MISSING_WORKSHEET',
        error_message: 'Worksheet not found: ' + spec.sheetNames.join(' / ')
      });
      continue;
    }

    var parsed = parseSheet(rows, spec);
    output.sheets[names[i]] = parsed;
    if (!parsed.ok) output.ok = false;
  }

  if (opts.allowMissingSheets) output.ok = Object.keys(output.sheets).length > 0;
  return output;
}

/** Case- and whitespace-insensitive sheet lookup, so a renamed tab still matches. */
function findSheet(sheets, candidateNames) {
  var normalized = {};
  for (var name in sheets) {
    if (Object.prototype.hasOwnProperty.call(sheets, name)) {
      normalized[normalizeHeader(name)] = sheets[name];
    }
  }
  for (var i = 0; i < candidateNames.length; i++) {
    var key = normalizeHeader(candidateNames[i]);
    if (Object.prototype.hasOwnProperty.call(normalized, key)) return normalized[key];
  }
  return null;
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    SCHEMA_VERSION: SCHEMA_VERSION,
    CONTRACT_SPEC: CONTRACT_SPEC,
    EXECUTIVE_SPEC: EXECUTIVE_SPEC,
    validateSheet: validateSheet,
    parseSheet: parseSheet,
    parseWorkbook: parseWorkbook
  };
}
