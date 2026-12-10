/**
 * Pure normalization helpers for the canteen punching import.
 *
 * Plain function declarations so Apps Script picks them up as globals (clasp
 * pushes .js as .gs). The CommonJS footer at the bottom exists only so the
 * same code can be unit tested with `node --test`; Apps Script has no `module`
 * and skips it.
 *
 * Every function here is deterministic and does no I/O. Keep it that way: this
 * is the only part of the ingestion path that can be tested without Google.
 */

/** Lowercases, strips punctuation and collapses whitespace to an identifier. */
function normalizeHeader(label) {
  if (label === null || label === undefined) return '';
  return String(label)
    .replace(/\u00a0/g, ' ')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

/**
 * Maps a worksheet's header row to internal column keys, resolving repeated
 * labels by their source column position.
 *
 * The EXECUTIVES worksheet has two columns both named "Punch Type" (source
 * columns J and M). They must become two distinct fields; neither may
 * overwrite the other.
 */
function resolveHeaderKeys(headers, positionalOverrides) {
  var overrides = positionalOverrides || {};
  var seen = {};
  var keys = [];

  for (var i = 0; i < headers.length; i++) {
    if (Object.prototype.hasOwnProperty.call(overrides, String(i))) {
      keys.push(overrides[String(i)]);
      continue;
    }

    var base = normalizeHeader(headers[i]);
    if (base === '') {
      keys.push('');
      continue;
    }

    if (seen[base] === undefined) {
      seen[base] = 1;
      keys.push(base);
    } else {
      seen[base] += 1;
      keys.push(base + '_' + seen[base]);
    }
  }

  return keys;
}

/**
 * Finds the 0-based index of the header row.
 *
 * The CONTRACT LIST worksheet has a blank first row with the real headers on
 * row 2, so the header row is never assumed to be the first one.
 */
function detectHeaderRow(rows, requiredLabels, maxScan) {
  var limit = Math.min(rows.length, maxScan || 10);
  var required = requiredLabels.map(normalizeHeader);

  for (var i = 0; i < limit; i++) {
    var present = {};
    for (var c = 0; c < rows[i].length; c++) present[normalizeHeader(rows[i][c])] = true;

    var all = true;
    for (var r = 0; r < required.length; r++) {
      if (!present[required[r]]) {
        all = false;
        break;
      }
    }
    if (all) return i;
  }

  return -1;
}

/**
 * Normalizes a source employee/card identifier.
 *
 * Identifiers stay strings. Leading zeros are significant, so a value that
 * arrived as a spreadsheet number is rendered without exponent or decimal
 * noise but never zero-padded back.
 */
function normalizeIdentifier(value) {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number') {
    if (!isFinite(value)) return '';
    // toFixed/String both emit exponent notation past 1e21, which would corrupt
    // the identifier. A number that large has already lost precision upstream:
    // real identifiers must arrive as text, and this only keeps the value
    // readable so the row can be reviewed.
    return value.toLocaleString('en-US', { useGrouping: false, maximumFractionDigits: 20 });
  }
  return String(value).replace(/\u00a0/g, ' ').trim();
}

/** Excel/Sheets serial day 0 is 1899-12-30 in the 1900 date system. */
var SERIAL_EPOCH_UTC = Date.UTC(1899, 11, 30);

var MONTHS = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6,
  jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12
};

function pad2(n) {
  return (n < 10 ? '0' : '') + n;
}

function isoDate(y, m, d) {
  if (m < 1 || m > 12 || d < 1 || d > 31) return null;
  // Reject impossible days such as 31 February.
  var probe = new Date(Date.UTC(y, m - 1, d));
  if (probe.getUTCFullYear() !== y || probe.getUTCMonth() !== m - 1 || probe.getUTCDate() !== d) {
    return null;
  }
  return y + '-' + pad2(m) + '-' + pad2(d);
}

/**
 * Parses a source date into `yyyy-mm-dd`, or returns null so the row can be
 * rejected with an explanation. Never guesses.
 *
 * Supported inputs: a Date (as Google Sheets conversion yields), an Excel
 * serial number, `yyyy-mm-dd`, `dd/mm/yyyy`, `dd-mm-yyyy` and `dd-MMM-yyyy`.
 *
 * Slash and dash numeric forms are read as DAY first, matching the Indian
 * source system. `02/03/2026` is therefore 2 March 2026, not 3 February. If a
 * future source emits month-first dates this function must be changed
 * deliberately, not patched at the call site.
 */
function parseSourceDate(value) {
  if (value === null || value === undefined || value === '') return null;

  if (value instanceof Date) {
    if (isNaN(value.getTime())) return null;
    return isoDate(value.getFullYear(), value.getMonth() + 1, value.getDate());
  }

  if (typeof value === 'number') {
    if (!isFinite(value) || value <= 0) return null;
    var ms = SERIAL_EPOCH_UTC + Math.floor(value) * 86400000;
    var fromSerial = new Date(ms);
    return isoDate(fromSerial.getUTCFullYear(), fromSerial.getUTCMonth() + 1, fromSerial.getUTCDate());
  }

  var text = String(value).trim();
  if (text === '') return null;

  var iso = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T ].*)?$/.exec(text);
  if (iso) return isoDate(Number(iso[1]), Number(iso[2]), Number(iso[3]));

  var numeric = /^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{4})$/.exec(text);
  if (numeric) return isoDate(Number(numeric[3]), Number(numeric[2]), Number(numeric[1]));

  var named = /^(\d{1,2})[\-\/ ]([A-Za-z]{3,})[\-\/ ](\d{4})$/.exec(text);
  if (named) {
    var month = MONTHS[named[2].slice(0, 3).toLowerCase()];
    if (!month) return null;
    return isoDate(Number(named[3]), month, Number(named[1]));
  }

  return null;
}

/**
 * Parses a source time into `HH:mm:ss`, or null.
 *
 * Supported inputs: a Date, a spreadsheet fraction of a day, `HH:mm`,
 * `HH:mm:ss` and the same with an am/pm suffix.
 */
function parseSourceTime(value) {
  if (value === null || value === undefined || value === '') return null;

  if (value instanceof Date) {
    if (isNaN(value.getTime())) return null;
    return pad2(value.getHours()) + ':' + pad2(value.getMinutes()) + ':' + pad2(value.getSeconds());
  }

  if (typeof value === 'number') {
    if (!isFinite(value) || value < 0) return null;
    var fraction = value - Math.floor(value);
    var total = Math.round(fraction * 86400);
    if (total >= 86400) total = 86399;
    return pad2(Math.floor(total / 3600)) + ':' + pad2(Math.floor((total % 3600) / 60)) + ':' + pad2(total % 60);
  }

  var text = String(value).trim().toLowerCase();
  if (text === '') return null;

  // A time-only spreadsheet cell is stored as a datetime on the 1899-12-30
  // epoch, so a reader that hands back ISO strings yields
  // "1899-12-30T02:42:00.000Z" for a 02:42 punch. The clock digits are read
  // straight out of the string: Excel holds wall-clock values with no timezone,
  // and converting through a Date would shift them.
  var isoDateTime = /^\d{4}-\d{2}-\d{2}[t ](\d{2}):(\d{2})(?::(\d{2}))?/.exec(text);
  if (isoDateTime) {
    var isoHours = Number(isoDateTime[1]);
    var isoMinutes = Number(isoDateTime[2]);
    var isoSeconds = isoDateTime[3] ? Number(isoDateTime[3]) : 0;
    if (isoHours > 23 || isoMinutes > 59 || isoSeconds > 59) return null;
    return pad2(isoHours) + ':' + pad2(isoMinutes) + ':' + pad2(isoSeconds);
  }

  var match = /^(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(am|pm)?$/.exec(text);
  if (!match) return null;

  var hours = Number(match[1]);
  var minutes = Number(match[2]);
  var seconds = match[3] ? Number(match[3]) : 0;
  var suffix = match[4];

  if (suffix) {
    if (hours < 1 || hours > 12) return null;
    if (suffix === 'pm' && hours !== 12) hours += 12;
    if (suffix === 'am' && hours === 12) hours = 0;
  }

  if (hours > 23 || minutes > 59 || seconds > 59) return null;
  return pad2(hours) + ':' + pad2(minutes) + ':' + pad2(seconds);
}

/**
 * Builds the stable string that is hashed into source_record_hash.
 *
 * Field order is fixed by the caller, values are normalized, and a missing
 * value is distinguishable from an empty string. Hashing itself happens in the
 * Apps Script layer (Utilities.computeDigest) so this stays testable.
 */
function canonicalRecordString(values) {
  var parts = [];
  for (var i = 0; i < values.length; i++) {
    var v = values[i];
    if (v === null || v === undefined) {
      parts.push('\u0000');
    } else {
      parts.push(String(v).replace(/\u00a0/g, ' ').trim().toUpperCase());
    }
  }
  return parts.join('\u001f');
}

/** True when every cell in the row is blank. Blank rows are counted, not rejected. */
function isBlankRow(row) {
  for (var i = 0; i < row.length; i++) {
    var v = row[i];
    if (v !== null && v !== undefined && String(v).trim() !== '') return false;
  }
  return true;
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    normalizeHeader: normalizeHeader,
    resolveHeaderKeys: resolveHeaderKeys,
    detectHeaderRow: detectHeaderRow,
    normalizeIdentifier: normalizeIdentifier,
    parseSourceDate: parseSourceDate,
    parseSourceTime: parseSourceTime,
    canonicalRecordString: canonicalRecordString,
    isBlankRow: isBlankRow
  };
}
