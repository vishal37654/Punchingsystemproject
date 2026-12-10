import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { describe, it } from 'node:test'

const require = createRequire(import.meta.url)
const N = require('../apps-script/Normalize.js')

describe('normalizeHeader', () => {
  it('collapses punctuation, case and non-breaking spaces', () => {
    assert.equal(N.normalizeHeader('Sr.No.'), 'sr_no')
    assert.equal(N.normalizeHeader('Employee No. (Custom Field 1)'), 'employee_no_custom_field_1')
    assert.equal(N.normalizeHeader('  Punched@PA\u00a0'), 'punched_pa')
    assert.equal(N.normalizeHeader(null), '')
  })
})

describe('resolveHeaderKeys', () => {
  it('keeps both columns when a label repeats', () => {
    const keys = N.resolveHeaderKeys(['Punch date', 'Punch Type', 'Clock No', 'Punch Type'])
    assert.deepEqual(keys, ['punch_date', 'punch_type', 'clock_no', 'punch_type_2'])
  })

  it('applies positional overrides so the two Punch Type columns get distinct names', () => {
    // Source columns J (index 9) and M (index 12) of EXECUTIVES.
    const headers = new Array(13).fill('')
    headers[9] = 'Punch Type'
    headers[12] = 'Punch Type'
    const keys = N.resolveHeaderKeys(headers, { 9: 'punch_type_code', 12: 'punch_type_description' })
    assert.equal(keys[9], 'punch_type_code')
    assert.equal(keys[12], 'punch_type_description')
    assert.notEqual(keys[9], keys[12])
  })
})

describe('detectHeaderRow', () => {
  it('finds headers on row 2 when row 1 is blank', () => {
    const rows = [
      ['', '', '', ''],
      ['Sr.No.', 'Card Number', 'Employee Code', 'Swipe Date'],
      ['1', '0012', '0456', '01/12/2026'],
    ]
    assert.equal(N.detectHeaderRow(rows, ['Card Number', 'Swipe Date']), 1)
  })

  it('returns -1 when a required header is missing', () => {
    const rows = [['Sr.No.', 'Card Number']]
    assert.equal(N.detectHeaderRow(rows, ['Card Number', 'Swipe Date']), -1)
  })
})

describe('normalizeIdentifier', () => {
  it('preserves leading zeros and trims whitespace', () => {
    assert.equal(N.normalizeIdentifier('  0045678 '), '0045678')
    assert.equal(N.normalizeIdentifier('\u00a0A-1029'), 'A-1029')
  })

  it('renders a numeric cell without exponent or decimal noise', () => {
    assert.equal(N.normalizeIdentifier(45678), '45678')
    assert.equal(N.normalizeIdentifier(1e21), '1000000000000000000000')
  })

  it('does not invent a value', () => {
    assert.equal(N.normalizeIdentifier(null), '')
    assert.equal(N.normalizeIdentifier(undefined), '')
  })
})

describe('parseSourceDate', () => {
  it('reads numeric slash and dash dates as day first', () => {
    assert.equal(N.parseSourceDate('02/03/2026'), '2026-03-02')
    assert.equal(N.parseSourceDate('2-3-2026'), '2026-03-02')
    assert.equal(N.parseSourceDate('31/12/2026'), '2026-12-31')
  })

  it('reads ISO and named-month forms', () => {
    assert.equal(N.parseSourceDate('2026-12-01'), '2026-12-01')
    assert.equal(N.parseSourceDate('01-Dec-2026'), '2026-12-01')
    assert.equal(N.parseSourceDate('1 december 2026'), '2026-12-01')
  })

  it('reads a Date and an Excel serial', () => {
    assert.equal(N.parseSourceDate(new Date(2026, 11, 1, 9, 30)), '2026-12-01')
    // Serial 1 is 1899-12-31; 45992 is 2025-12-10.
    assert.equal(N.parseSourceDate(1), '1899-12-31')
    assert.equal(N.parseSourceDate(46001), '2025-12-10')
  })

  it('rejects rather than guesses', () => {
    assert.equal(N.parseSourceDate('31/02/2026'), null)
    assert.equal(N.parseSourceDate('13/13/2026'), null)
    assert.equal(N.parseSourceDate('next tuesday'), null)
    assert.equal(N.parseSourceDate(''), null)
    assert.equal(N.parseSourceDate(null), null)
    assert.equal(N.parseSourceDate('12/01/26'), null)
  })
})

describe('parseSourceTime', () => {
  it('reads 24-hour, am/pm, Date and day-fraction forms', () => {
    assert.equal(N.parseSourceTime('09:05'), '09:05:00')
    assert.equal(N.parseSourceTime('13:45:30'), '13:45:30')
    assert.equal(N.parseSourceTime('1:45 PM'), '13:45:00')
    assert.equal(N.parseSourceTime('12:30 am'), '00:30:00')
    assert.equal(N.parseSourceTime('12:30 pm'), '12:30:00')
    assert.equal(N.parseSourceTime(new Date(2026, 11, 1, 7, 8, 9)), '07:08:09')
    assert.equal(N.parseSourceTime(0.5), '12:00:00')
  })

  it('reads an ISO datetime, as a time-only Excel cell produces', () => {
    // Excel stores a time-only cell on the 1899-12-30 epoch.
    assert.equal(N.parseSourceTime('1899-12-30T02:42:00.000Z'), '02:42:00')
    assert.equal(N.parseSourceTime('1899-12-30T14:05:30.000Z'), '14:05:30')
    assert.equal(N.parseSourceTime('2026-12-08 09:05:00'), '09:05:00')
  })

  it('reads the clock digits without timezone conversion', () => {
    // Converting through a Date would shift the wall-clock value the sheet holds.
    assert.equal(N.parseSourceTime('1899-12-30T23:59:00.000Z'), '23:59:00')
    assert.equal(N.parseSourceTime('1899-12-30T00:01:00.000Z'), '00:01:00')
  })

  it('rejects out-of-range and unparseable values', () => {
    assert.equal(N.parseSourceTime('25:00'), null)
    assert.equal(N.parseSourceTime('09:75'), null)
    assert.equal(N.parseSourceTime('13:00 pm'), null)
    assert.equal(N.parseSourceTime('morning'), null)
    assert.equal(N.parseSourceTime('1899-12-30T25:00:00.000Z'), null)
    assert.equal(N.parseSourceTime(null), null)
  })
})

describe('canonicalRecordString', () => {
  it('is stable across whitespace and case differences', () => {
    const a = N.canonicalRecordString(['CONTRACT', ' 0045 ', '2026-12-01', '09:05:00', 'alfd enr canteen 1'])
    const b = N.canonicalRecordString(['CONTRACT', '0045', '2026-12-01', '09:05:00', 'ALFD ENR CANTEEN 1'])
    assert.equal(a, b)
  })

  it('distinguishes a missing value from an empty string', () => {
    assert.notEqual(N.canonicalRecordString([null]), N.canonicalRecordString(['']))
  })

  it('does not collide when field boundaries shift', () => {
    assert.notEqual(N.canonicalRecordString(['AB', 'C']), N.canonicalRecordString(['A', 'BC']))
  })
})

describe('isBlankRow', () => {
  it('treats whitespace-only rows as blank', () => {
    assert.equal(N.isBlankRow(['', null, '  ', undefined]), true)
    assert.equal(N.isBlankRow(['', 0]), false)
  })
})
