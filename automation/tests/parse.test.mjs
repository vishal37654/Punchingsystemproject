import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { describe, it } from 'node:test'

const require = createRequire(import.meta.url)
const P = require('../apps-script/Parse.js')

/** CONTRACT LIST as it really arrives: blank row 1, headers on row 2, blank column A. */
const CONTRACT_HEADERS = [null, 'Sr.No.', 'Card Number', 'Employee Code', 'Employee No. (Custom Field 1)',
  'Employee Name', 'Department', 'Category', 'Contractor', 'Swipe Date', 'Swipe Time', 'Door']

/** Copies the header row: a test that edits it must not affect the next test. */
function contractRows(dataRows) {
  return [new Array(12).fill(null), [...CONTRACT_HEADERS], ...dataRows]
}

function contractRow(over = {}) {
  const base = [null, 1, 45678, 'EMP-0001', 'CF0001', 'ASHA SYNTHETIC', 'MOULDING EL',
    'Third Party Contract Labour', 'BISMILLA ENTERPRISES_EF', new Date(2026, 11, 1), '09:05', 'ALFD ENR CANTEEN 1']
  for (const [index, value] of Object.entries(over)) base[Number(index)] = value
  return base
}

/** EXECUTIVES: headers on row 1, two columns both named Punch Type (indices 9 and 12). */
const EXEC_HEADERS = ['Punch date', 'Version', 'Employee No', 'Old Emp. No', 'Employee Name', 'Dept Code',
  'Start Time', 'Process Date', 'Process Status', 'Punch Type', 'Clock No', 'Punched@PA', 'Punch Type']

function execRow(over = {}) {
  const base = [new Date(2026, 11, 8), '01', '  122748', '4662', 'BHARAT TESTCASE', 'F21',
    new Date(1899, 11, 30, 2, 34), null, 'X', '', '888', '1070', 'System Upload (Through Clock)']
  for (const [index, value] of Object.entries(over)) base[Number(index)] = value
  return base
}

describe('validateSheet', () => {
  it('finds the CONTRACT header row below the blank first row', () => {
    const result = P.validateSheet(contractRows([contractRow()]), P.CONTRACT_SPEC)
    assert.equal(result.ok, true)
    assert.equal(result.headerRowIndex, 1)
  })

  it('names the missing header instead of failing vaguely', () => {
    const rows = contractRows([contractRow()])
    rows[1][9] = null // drop "Swipe Date"
    const result = P.validateSheet(rows, P.CONTRACT_SPEC)
    assert.equal(result.ok, false)
    assert.deepEqual(result.missingHeaders, ['Swipe Date'])
  })

  it('reports unexpected extra columns without failing', () => {
    const rows = contractRows([[...contractRow(), 'surprise']])
    rows[1] = [...CONTRACT_HEADERS, 'Shift Code']
    const result = P.validateSheet(rows, P.CONTRACT_SPEC)
    assert.equal(result.ok, true)
    assert.deepEqual(result.extraColumns.map((c) => c.key), ['shift_code'])
  })

  it('rejects an empty worksheet', () => {
    assert.equal(P.validateSheet([], P.CONTRACT_SPEC).error, 'EMPTY_SHEET')
  })
})

describe('parseSheet — CONTRACT LIST', () => {
  it('maps fields by header name despite the blank first column', () => {
    const result = P.parseSheet(contractRows([contractRow()]), P.CONTRACT_SPEC)
    assert.equal(result.counts.accepted, 1)
    const record = result.records[0]
    assert.equal(record.employee_code, 'EMP-0001')
    assert.equal(record.department, 'MOULDING EL')
    assert.equal(record.door, 'ALFD ENR CANTEEN 1')
    assert.equal(record.swipe_date, '2026-12-01')
    assert.equal(record.swipe_time, '09:05:00')
  })

  it('keeps a numeric Card Number as text', () => {
    const result = P.parseSheet(contractRows([contractRow({ 2: 45678 })]), P.CONTRACT_SPEC)
    assert.equal(result.records[0].card_number, '45678')
    assert.equal(typeof result.records[0].card_number, 'string')
  })

  it('reports the Excel row number on a rejection', () => {
    // Data starts on row 3 of the sheet.
    const result = P.parseSheet(contractRows([contractRow(), contractRow({ 9: 'not-a-date' })]), P.CONTRACT_SPEC)
    assert.equal(result.counts.rejected, 1)
    assert.equal(result.rejected[0].source_row_number, 4)
    assert.equal(result.rejected[0].error_code, 'UNPARSEABLE_DATE')
  })

  it('separates a missing date from an unreadable one', () => {
    const result = P.parseSheet(contractRows([contractRow({ 9: '' })]), P.CONTRACT_SPEC)
    assert.equal(result.rejected[0].error_code, 'MISSING_REQUIRED_FIELD')
  })

  it('accepts a blank time but rejects an unreadable one', () => {
    const blank = P.parseSheet(contractRows([contractRow({ 10: '' })]), P.CONTRACT_SPEC)
    assert.equal(blank.counts.accepted, 1)
    assert.equal(blank.records[0].swipe_time, null)

    const bad = P.parseSheet(contractRows([contractRow({ 10: '99:99' })]), P.CONTRACT_SPEC)
    assert.equal(bad.counts.accepted, 0)
    assert.equal(bad.rejected[0].error_code, 'UNPARSEABLE_TIME')
  })

  it('rejects a row with no usable employee identifier', () => {
    const result = P.parseSheet(contractRows([contractRow({ 2: '', 3: '', 4: '' })]), P.CONTRACT_SPEC)
    assert.equal(result.rejected[0].error_code, 'MISSING_EMPLOYEE_IDENTIFIER')
  })

  it('falls back through the identifier list in order', () => {
    const result = P.parseSheet(contractRows([contractRow({ 3: '', 4: 'CF0001' })]), P.CONTRACT_SPEC)
    assert.equal(result.records[0].source_employee_identifier, 'CF0001')
  })

  it('counts blank rows separately so the batch reconciles', () => {
    const rows = contractRows([contractRow(), new Array(12).fill(''), contractRow({ 9: 'nope' })])
    const result = P.parseSheet(rows, P.CONTRACT_SPEC)
    const { total, accepted, rejected, blank } = result.counts
    assert.deepEqual({ total, accepted, rejected, blank }, { total: 3, accepted: 1, rejected: 1, blank: 1 })
    assert.equal(accepted + rejected + blank, total)
  })
})

describe('parseSheet — EXECUTIVES', () => {
  const rows = (data) => [[...EXEC_HEADERS], ...data]

  it('keeps both Punch Type columns distinct', () => {
    const result = P.parseSheet(rows([execRow()]), P.EXECUTIVE_SPEC)
    assert.equal(result.counts.accepted, 1)
    const record = result.records[0]
    assert.equal(record.punch_type_code, '')
    assert.equal(record.punch_type_description, 'System Upload (Through Clock)')
  })

  it('does not let the second Punch Type overwrite the first', () => {
    const result = P.parseSheet(rows([execRow({ 9: 'A', 12: 'B' })]), P.EXECUTIVE_SPEC)
    const record = result.records[0]
    assert.equal(record.punch_type_code, 'A')
    assert.equal(record.punch_type_description, 'B')
  })

  it('trims the leading whitespace on Employee No', () => {
    const result = P.parseSheet(rows([execRow()]), P.EXECUTIVE_SPEC)
    assert.equal(result.records[0].employee_no, '122748')
    assert.equal(result.records[0].source_employee_identifier, '122748')
  })

  it('reads headers from row 1', () => {
    assert.equal(P.validateSheet(rows([execRow()]), P.EXECUTIVE_SPEC).headerRowIndex, 0)
  })
})

describe('record hashing', () => {
  it('gives identical rows the same canonical string', () => {
    const a = P.parseSheet(contractRows([contractRow()]), P.CONTRACT_SPEC).records[0]
    const b = P.parseSheet(contractRows([contractRow()]), P.CONTRACT_SPEC).records[0]
    assert.equal(a.canonical_record_string, b.canonical_record_string)
  })

  it('changes when any source value changes', () => {
    const a = P.parseSheet(contractRows([contractRow()]), P.CONTRACT_SPEC).records[0]
    const b = P.parseSheet(contractRows([contractRow({ 11: 'ALFD ENR CANTEEN 2' })]), P.CONTRACT_SPEC).records[0]
    assert.notEqual(a.canonical_record_string, b.canonical_record_string)
  })

  it('separates the two sheets even with equal values', () => {
    const contract = P.parseSheet(contractRows([contractRow()]), P.CONTRACT_SPEC).records[0]
    const exec = P.parseSheet([[...EXEC_HEADERS], execRow()], P.EXECUTIVE_SPEC).records[0]
    assert.ok(contract.canonical_record_string.startsWith('CONTRACT'))
    assert.ok(exec.canonical_record_string.startsWith('EXECUTIVE'))
  })
})

describe('parseWorkbook', () => {
  it('parses both sheets and keeps them separately addressable', () => {
    const result = P.parseWorkbook({
      'CONTRACT LIST': contractRows([contractRow()]),
      'EXECUTIVES ASSOCIATES APPRENTIC': [[...EXEC_HEADERS], execRow()],
    })
    assert.equal(result.ok, true)
    assert.equal(result.sheets.CONTRACT.counts.accepted, 1)
    assert.equal(result.sheets.EXECUTIVE.counts.accepted, 1)
  })

  it('fails when a worksheet is missing, naming it', () => {
    const result = P.parseWorkbook({ 'CONTRACT LIST': contractRows([contractRow()]) })
    assert.equal(result.ok, false)
    assert.equal(result.errors[0].error_code, 'MISSING_WORKSHEET')
    assert.match(result.errors[0].error_message, /EXECUTIVES/)
  })

  it('matches a sheet name regardless of case and spacing', () => {
    const result = P.parseWorkbook({
      '  contract list ': contractRows([contractRow()]),
      'Executives Associates Apprentic': [[...EXEC_HEADERS], execRow()],
    })
    assert.equal(result.ok, true)
  })
})
