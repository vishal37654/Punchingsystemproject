import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { createRequire } from 'node:module'
import { describe, it } from 'node:test'

const require = createRequire(import.meta.url)
const P = require('../apps-script/Parse.js')
const B = require('../apps-script/Batch.js')

/** Stands in for Utilities.computeDigest under Apps Script. */
const sha256 = (text) => createHash('sha256').update(text, 'utf8').digest('hex')

const CONTRACT_HEADERS = [null, 'Sr.No.', 'Card Number', 'Employee Code', 'Employee No. (Custom Field 1)',
  'Employee Name', 'Department', 'Category', 'Contractor', 'Swipe Date', 'Swipe Time', 'Door']
const EXEC_HEADERS = ['Punch date', 'Version', 'Employee No', 'Old Emp. No', 'Employee Name', 'Dept Code',
  'Start Time', 'Process Date', 'Process Status', 'Punch Type', 'Clock No', 'Punched@PA', 'Punch Type']

function contractRow(over = {}) {
  const base = [null, 1, 45678, 'EMP-0001', 'CF0001', 'ASHA SYNTHETIC', 'MOULDING EL',
    'Third Party Contract Labour', 'BISMILLA ENTERPRISES_EF', new Date(2026, 11, 1), '09:05', 'ALFD ENR CANTEEN 1']
  for (const [index, value] of Object.entries(over)) base[Number(index)] = value
  return base
}

function execRow(over = {}) {
  const base = [new Date(2026, 11, 8), '01', '  122748', '4662', 'BHARAT TESTCASE', 'F21',
    new Date(1899, 11, 30, 2, 34), null, 'X', '', '888', '1070', 'System Upload (Through Clock)']
  for (const [index, value] of Object.entries(over)) base[Number(index)] = value
  return base
}

function workbook({ contract = [contractRow()], executive = [execRow()] } = {}) {
  return P.parseWorkbook({
    'CONTRACT LIST': [new Array(12).fill(null), [...CONTRACT_HEADERS], ...contract],
    'EXECUTIVES ASSOCIATES APPRENTIC': [[...EXEC_HEADERS], ...executive],
  })
}

const CONTEXT = {
  gmailMessageId: 'msg-abc',
  attachmentId: 'att-xyz',
  attachmentName: 'CANTEEN PUNCHING DETAILS.xlsx',
  sender: 'reports@example.com',
  subject: 'Daily canteen punching',
  receivedAt: new Date('2026-12-10T03:30:00.000Z'),
  fileSha256: 'f'.repeat(64),
}

describe('buildImportPayload', () => {
  it('refuses to build without the idempotency keys', () => {
    assert.throws(() => B.buildImportPayload(workbook(), { attachmentId: 'a' }, sha256), /gmailMessageId/)
    assert.throws(() => B.buildImportPayload(workbook(), { gmailMessageId: 'm' }, sha256), /attachmentId/)
  })

  it('accepts a manual upload with no email to key on', () => {
    const payload = B.buildImportPayload(
      workbook(),
      { source: 'MANUAL', attachmentName: 'CANTEEN.xlsx', fileSha256: 'a'.repeat(64) },
      sha256,
    )
    assert.equal(payload.email_import, null)
    assert.equal(payload.import_batch.source_filename, 'CANTEEN.xlsx')
    assert.equal(payload.import_batch.file_sha256, 'a'.repeat(64))
    assert.equal(payload.contract_rows.length, 1)
  })

  it('still requires the idempotency keys when the source is not manual', () => {
    assert.throws(() => B.buildImportPayload(workbook(), { source: 'GMAIL' }, sha256), /gmailMessageId/)
  })

  it('requires a hash function', () => {
    assert.throws(() => B.buildImportPayload(workbook(), CONTEXT, null), /hashFn is required/)
  })

  it('carries the email and file identity for idempotency', () => {
    const payload = B.buildImportPayload(workbook(), CONTEXT, sha256)
    assert.equal(payload.email_import.gmail_message_id, 'msg-abc')
    assert.equal(payload.email_import.attachment_id, 'att-xyz')
    assert.equal(payload.email_import.received_at, '2026-12-10T03:30:00.000Z')
    assert.equal(payload.import_batch.file_sha256, 'f'.repeat(64))
    assert.equal(payload.import_batch.schema_version, P.SCHEMA_VERSION)
  })

  it('totals both sheets separately and rejections together', () => {
    const payload = B.buildImportPayload(
      workbook({ contract: [contractRow(), contractRow({ 9: 'not-a-date' })] }),
      CONTEXT,
      sha256,
    )
    const batch = payload.import_batch
    assert.equal(batch.contract_rows_total, 2)
    assert.equal(batch.contract_rows_accepted, 1)
    assert.equal(batch.executive_rows_total, 1)
    assert.equal(batch.executive_rows_accepted, 1)
    assert.equal(batch.rows_rejected, 1)
  })

  it('refuses a batch whose counts do not reconcile', () => {
    const broken = workbook()
    broken.sheets.CONTRACT.counts.total = 99
    assert.throws(() => B.buildImportPayload(broken, CONTEXT, sha256), /do not reconcile/)
  })

  it('reports sheet-level failures and row rejections with their source rows', () => {
    const wb = workbook({ contract: [contractRow({ 9: 'nope' })] })
    const payload = B.buildImportPayload(wb, CONTEXT, sha256)
    const errors = payload.processing_errors
    assert.equal(errors.length, 1)
    assert.equal(errors[0].source_sheet, 'CONTRACT')
    assert.equal(errors[0].source_row_number, 3)
    assert.equal(errors[0].error_code, 'UNPARSEABLE_DATE')
  })
})

describe('buildRows', () => {
  it('emits exactly the raw table columns, nothing from the parser', () => {
    const payload = B.buildImportPayload(workbook(), CONTEXT, sha256)
    assert.deepEqual(Object.keys(payload.contract_rows[0]).sort(), [...B.CONTRACT_COLUMNS].sort())
    assert.deepEqual(Object.keys(payload.executive_rows[0]).sort(), [...B.EXECUTIVE_COLUMNS].sort())
    assert.equal('canonical_record_string' in payload.contract_rows[0], false)
    assert.equal('source_employee_identifier' in payload.contract_rows[0], false)
  })

  it('hashes each row and gives different rows different hashes', () => {
    const payload = B.buildImportPayload(
      workbook({ contract: [contractRow(), contractRow({ 11: 'ALFD ENR CANTEEN 2' })] }),
      CONTEXT,
      sha256,
    )
    const [first, second] = payload.contract_rows
    assert.match(first.source_record_hash, /^[0-9a-f]{64}$/)
    assert.notEqual(first.source_record_hash, second.source_record_hash)
  })

  it('gives the same row the same hash across runs', () => {
    const a = B.buildImportPayload(workbook(), CONTEXT, sha256).contract_rows[0]
    const b = B.buildImportPayload(workbook(), CONTEXT, sha256).contract_rows[0]
    assert.equal(a.source_record_hash, b.source_record_hash)
  })

  it('sends an absent cell as null rather than an empty string', () => {
    const payload = B.buildImportPayload(workbook({ contract: [contractRow({ 8: '' })] }), CONTEXT, sha256)
    assert.equal(payload.contract_rows[0].contractor, null)
  })

  it('keeps the two Punch Type columns apart in the payload', () => {
    const payload = B.buildImportPayload(workbook({ executive: [execRow({ 9: 'A' })] }), CONTEXT, sha256)
    const row = payload.executive_rows[0]
    assert.equal(row.punch_type_code, 'A')
    assert.equal(row.punch_type_description, 'System Upload (Through Clock)')
  })

  it('carries an unreadable process_date as null instead of failing the row', () => {
    const payload = B.buildImportPayload(workbook({ executive: [execRow({ 7: 'rubbish' })] }), CONTEXT, sha256)
    assert.equal(payload.executive_rows[0].process_date, null)
    assert.equal(payload.import_batch.executive_rows_accepted, 1)
  })

  it('fails loudly if the hash function returns nothing', () => {
    assert.throws(() => B.buildImportPayload(workbook(), CONTEXT, () => ''), /returned no value/)
  })
})

describe('chunk', () => {
  it('splits rows into batches and keeps every row exactly once', () => {
    const rows = Array.from({ length: 7 }, (_, i) => ({ i }))
    const batches = B.chunk(rows, 3)
    assert.deepEqual(batches.map((b) => b.length), [3, 3, 1])
    assert.deepEqual(batches.flat(), rows)
  })

  it('returns nothing for no rows', () => {
    assert.deepEqual(B.chunk([], 100), [])
  })

  it('rejects a size that would loop forever', () => {
    assert.throws(() => B.chunk([{}], 0), /at least 1/)
  })
})

describe('summarizePayload', () => {
  it('reports what would be written, per sheet', () => {
    const payload = B.buildImportPayload(
      workbook({ contract: [contractRow(), contractRow({ 10: '99:99' })] }),
      CONTEXT,
      sha256,
    )
    const summary = B.summarizePayload(payload)
    assert.equal(summary.contract.total, 2)
    assert.equal(summary.contract.accepted, 1)
    assert.equal(summary.contract.rows_to_write, 1)
    assert.equal(summary.rejected, 1)
    assert.equal(summary.error_count, 1)
  })
})
