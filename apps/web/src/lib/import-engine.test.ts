import { describe, expect, it } from 'vitest'

import { SCHEMA_VERSION, buildManualPayload, chunk, parseWorkbook } from './import-engine'

/** Mirrors the real workbook: blank row 1, headers on row 2, blank column A. */
const CONTRACT_HEADERS = [
  null, 'Sr.No.', 'Card Number', 'Employee Code', 'Employee No. (Custom Field 1)',
  'Employee Name', 'Department', 'Category', 'Contractor', 'Swipe Date', 'Swipe Time', 'Door',
]
const EXEC_HEADERS = [
  'Punch date', 'Version', 'Employee No', 'Old Emp. No', 'Employee Name', 'Dept Code',
  'Start Time', 'Process Date', 'Process Status', 'Punch Type', 'Clock No', 'Punched@PA', 'Punch Type',
]

const sheets = () => ({
  'CONTRACT LIST': [
    new Array(12).fill(null),
    [...CONTRACT_HEADERS],
    [null, 1, 45678, '0012', 'CF0001', 'ASHA SYNTHETIC', 'MOULDING EL',
      'Third Party Contract Labour', 'BISMILLA ENTERPRISES_EF', '2026-12-08', '09:05', 'ALFD ENR CANTEEN 1'],
  ],
  'EXECUTIVES ASSOCIATES APPRENTIC': [
    [...EXEC_HEADERS],
    ['2026-12-08', 1, 'E-0001', 'OLD-1', 'RAVI KUMAR', 'D01', '12:15',
      '2026-12-09T00:00:00.000Z', 'X', null, 'C-1', 'PA-1', 'System Upload (Through Clock)'],
  ],
})

describe('import engine in the browser', () => {
  it('loads all three Apps Script sources into one scope', () => {
    expect(typeof parseWorkbook).toBe('function')
    expect(SCHEMA_VERSION).toMatch(/^\d{4}-\d{2}-\d{2}$/)
  })

  it('parses both worksheets and keeps them separate', () => {
    const parsed = parseWorkbook(sheets())
    expect(parsed.ok).toBe(true)
    expect(parsed.sheets.CONTRACT?.counts.accepted).toBe(1)
    expect(parsed.sheets.EXECUTIVE?.counts.accepted).toBe(1)
  })

  it('keeps a leading zero in an employee code', () => {
    const parsed = parseWorkbook(sheets())
    expect(parsed.sheets.CONTRACT?.records[0].employee_code).toBe('0012')
  })

  it('builds a manual payload with no email behind it', async () => {
    const parsed = parseWorkbook(sheets())
    const payload = await buildManualPayload(parsed, { name: 'book.xlsx', sha256: 'a'.repeat(64) })

    expect(payload.email_import).toBeNull()
    expect(payload.import_batch.source_filename).toBe('book.xlsx')
    expect(payload.import_batch.contract_rows_accepted).toBe(1)
    expect(payload.contract_rows).toHaveLength(1)
    expect(payload.executive_rows).toHaveLength(1)
  })

  it('hashes rows with real SHA-256, matching the Apps Script digest', async () => {
    const parsed = parseWorkbook(sheets())
    const payload = await buildManualPayload(parsed, { name: 'book.xlsx', sha256: 'a'.repeat(64) })
    const hash = payload.contract_rows[0].source_record_hash as string

    expect(hash).toMatch(/^[0-9a-f]{64}$/)

    // Same digest the Node tests compute for the same canonical string.
    const canonical = parsed.sheets.CONTRACT!.records[0].canonical_record_string
    const expected = Array.from(
      new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(canonical))),
    )
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('')
    expect(hash).toBe(expected)
  })

  it('rejects a bad date without failing the whole sheet', () => {
    const bad = sheets()
    bad['CONTRACT LIST'][2][9] = 'not-a-date'
    const parsed = parseWorkbook(bad)
    expect(parsed.sheets.CONTRACT?.counts.accepted).toBe(0)
    expect(parsed.sheets.CONTRACT?.counts.rejected).toBe(1)
  })

  it('chunks rows for batched inserts', () => {
    expect(chunk([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]])
  })
})
