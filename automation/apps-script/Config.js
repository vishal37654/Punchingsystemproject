/**
 * Script Property contract for the daily ingestion job (PRD 16).
 *
 * Values live in Script Properties, never in source control. The actual sender
 * address, subject rule and body markers are deployment configuration and are
 * not yet known (PRD 19 Q1-Q4). This file declares the keys and fails loudly
 * when one is missing; it must never carry a default for an unknown rule,
 * because a wrong default would silently import the wrong email.
 */

var REQUIRED_PROPERTIES = [
  'SUPABASE_URL',
  'SUPABASE_INGEST_SECRET',
  'GMAIL_ALLOWED_SENDER',
  'GMAIL_SUBJECT_RULE',
  'GMAIL_TEMPLATE_MARKERS',
  'GMAIL_SEARCH_LOOKBACK_DAYS',
  'APP_TIMEZONE'
];

var OPTIONAL_PROPERTIES = ['DRIVE_TEMP_FOLDER_ID'];

/**
 * Reads and validates configuration. Throws with the list of missing keys so a
 * misconfigured deployment fails on the first run instead of importing nothing
 * quietly for weeks.
 */
function loadConfig() {
  var store = PropertiesService.getScriptProperties();
  var raw = store.getProperties();
  var missing = [];

  for (var i = 0; i < REQUIRED_PROPERTIES.length; i++) {
    var key = REQUIRED_PROPERTIES[i];
    if (!raw[key] || String(raw[key]).trim() === '') missing.push(key);
  }

  if (missing.length > 0) {
    throw new Error('Missing Script Properties: ' + missing.join(', '));
  }

  var lookback = parseInt(raw.GMAIL_SEARCH_LOOKBACK_DAYS, 10);
  if (isNaN(lookback) || lookback < 1 || lookback > 30) {
    throw new Error('GMAIL_SEARCH_LOOKBACK_DAYS must be an integer between 1 and 30');
  }

  var subjectRule = parseRule(raw.GMAIL_SUBJECT_RULE);

  return {
    supabaseUrl: String(raw.SUPABASE_URL).trim().replace(/\/+$/, ''),
    ingestSecret: String(raw.SUPABASE_INGEST_SECRET),
    allowedSender: String(raw.GMAIL_ALLOWED_SENDER).trim().toLowerCase(),
    subjectRule: subjectRule,
    // All markers must be present in the body for a message to qualify.
    templateMarkers: String(raw.GMAIL_TEMPLATE_MARKERS)
      .split('|')
      .map(function (marker) { return marker.trim(); })
      .filter(function (marker) { return marker !== ''; }),
    lookbackDays: lookback,
    timezone: String(raw.APP_TIMEZONE).trim(),
    driveTempFolderId: raw.DRIVE_TEMP_FOLDER_ID ? String(raw.DRIVE_TEMP_FOLDER_ID).trim() : null
  };
}

/**
 * Parses `exact:...`, `contains:...` or `regex:...` into a matcher spec. The
 * rule type is explicit so nobody has to guess how a subject is compared.
 */
function parseRule(value) {
  var text = String(value);
  var separator = text.indexOf(':');
  if (separator < 1) {
    throw new Error('GMAIL_SUBJECT_RULE must start with exact:, contains: or regex:');
  }

  var type = text.slice(0, separator).trim().toLowerCase();
  var pattern = text.slice(separator + 1).trim();

  if (['exact', 'contains', 'regex'].indexOf(type) === -1) {
    throw new Error('Unsupported subject rule type: ' + type);
  }
  if (pattern === '') {
    throw new Error('GMAIL_SUBJECT_RULE pattern must not be empty');
  }

  return { type: type, pattern: pattern };
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { REQUIRED_PROPERTIES: REQUIRED_PROPERTIES, OPTIONAL_PROPERTIES: OPTIONAL_PROPERTIES, parseRule: parseRule };
}
