/**
 * Runs a real workbook through the import rules and prints what would happen,
 * without a database, a login or a network call.
 *
 *   node automation/inspect-workbook.mjs "CANTEEN PUNCHING DETAILS.xlsx"
 *
 * Personal data is masked by default. The real workbook holds employee records,
 * and this report is meant to be pasteable into a chat or a ticket. Pass
 * --unmasked only when you are looking at your own screen.
 */

import { createHash } from 'node:crypto'
import { createRequire } from 'node:module'
import path from 'node:path'
import process from 'node:process'

import ExcelJS from 'exceljs'

const require = createRequire(import.meta.url)
const P = require('./apps-script/Parse.js')
const B = require('./apps-script/Batch.js')

const sha256 = (text) => createHash('sha256').update(text, 'utf8').digest('hex')

/**
 * Excel stores wall-clock dates. ExcelJS hands them back as Date objects built
 * from UTC, so the UTC components are the authored values; reading them with
 * local getters would shift the day in any negative-offset timezone.
 */
function cellValue(cell) {
  const v = cell.value
  if (v === null || v === undefined) return null
  if (v instanceof Date) {
    const iso = v.toISOString()
    return iso.endsWith('T00:00:00.000Z') ? iso.slice(0, 10) : iso
  }
  if (typeof v === 'object') {
    if ('text' in v) return v.text
    if ('richText' in v) return v.richText.map((r) => r.text).join('')
    if ('result' in v) return v.result
    if ('hyperlink' in v) return v.text ?? v.hyperlink
    return String(v)
  }
  return v
}

function sheetToRows(worksheet) {
  const width = Math.max(worksheet.columnCount, 1)
  const rows = []
  worksheet.eachRow({ includeEmpty: true }, (row) => {
    const cells = []
    for (let c = 1; c <= width; c++) cells.push(cellValue(row.getCell(c)))
    rows.push(cells)
  })
  return rows
}

function mask(value) {
  if (value === null || value === undefined || value === '') return value
  const text = String(value)
  if (text.length <= 2) return '*'.repeat(text.length)
  return text.slice(0, 1) + '*'.repeat(Math.min(text.length - 2, 6)) + text.slice(-1)
}

const PERSONAL_FIELDS = new Set([
  'employee_name', 'card_number', 'employee_code', 'custom_employee_no',
  'employee_no', 'old_employee_no', 'clock_no', 'punched_at_pa', 'sr_no',
])

function maskRecord(record, unmasked) {
  if (unmasked) return record
  const out = {}
  for (const [key, value] of Object.entries(record)) {
    if (key === 'canonical_record_string') continue
    out[key] = PERSONAL_FIELDS.has(key) ? mask(value) : value
  }
  return out
}

function countBy(values) {
  const counts = new Map()
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1)
  return [...counts.entries()].sort((a, b) => b[1] - a[1])
}

function line(char = '-') {
  console.log(char.repeat(72))
}

async function main() {
  const args = process.argv.slice(2)
  const unmasked = args.includes('--unmasked')
  const file = args.find((a) => !a.startsWith('--'))

  if (!file) {
    console.error('Usage: node automation/inspect-workbook.mjs <workbook.xlsx> [--unmasked]')
    process.exit(2)
  }

  const workbook = new ExcelJS.Workbook()
  await workbook.xlsx.readFile(path.resolve(file))

  const sheets = {}
  workbook.eachSheet((worksheet) => {
    sheets[worksheet.name] = sheetToRows(worksheet)
  })

  line('=')
  console.log('WORKBOOK:', path.basename(file))
  console.log('Masking :', unmasked ? 'OFF (personal data visible)' : 'on')
  console.log('Sheets  :', Object.keys(sheets).map((n) => `"${n}" (${sheets[n].length} rows)`).join(', '))
  line('=')

  const parsed = P.parseWorkbook(sheets)
  console.log('\nSchema version:', parsed.schemaVersion)
  console.log('Workbook valid:', parsed.ok ? 'yes' : 'NO')
  for (const error of parsed.errors) console.log('  !', error.error_code, '-', error.error_message)

  for (const [name, sheet] of Object.entries(parsed.sheets)) {
    line()
    console.log(`SHEET ${name}  (${sheet.sourceSheet})`)
    console.log('  header row      :', sheet.headerRowIndex === -1 ? 'NOT FOUND' : `${sheet.headerRowIndex + 1} (1-based)`)
    console.log('  rows total      :', sheet.counts.total)
    console.log('  accepted        :', sheet.counts.accepted)
    console.log('  rejected        :', sheet.counts.rejected)
    console.log('  blank           :', sheet.counts.blank)

    const sum = sheet.counts.accepted + sheet.counts.rejected + sheet.counts.blank
    console.log('  reconciles      :', sum === sheet.counts.total ? 'yes' : `NO (${sum} vs ${sheet.counts.total})`)

    if (sheet.extraColumns.length > 0) {
      console.log('  extra columns   :', sheet.extraColumns.map((c) => `${c.label} -> ${c.key}`).join(', '))
    }
    for (const error of sheet.errors) console.log('  ! ', error.error_code, '-', error.error_message)

    if (sheet.rejected.length > 0) {
      console.log('  rejection reasons:')
      for (const [code, count] of countBy(sheet.rejected.map((r) => r.error_code))) {
        const examples = sheet.rejected.filter((r) => r.error_code === code).slice(0, 5)
        console.log(`    ${code}: ${count}  (rows ${examples.map((e) => e.source_row_number).join(', ')}${count > 5 ? ', …' : ''})`)
        console.log(`      e.g. ${examples[0].error_message}`)
      }
    }

    if (sheet.records.length === 0) continue

    const dates = sheet.records.map((r) => r[sheet.sourceSheet === 'CONTRACT' ? 'swipe_date' : 'punch_date']).sort()
    console.log('  date range      :', dates[0], '→', dates[dates.length - 1])
    console.log('  distinct dates  :', new Set(dates).size)
    console.log('  distinct employees (source ids):', new Set(sheet.records.map((r) => r.source_employee_identifier)).size)

    const dimension = (field) => {
      const values = sheet.records.map((r) => r[field]).filter((v) => v !== null && v !== undefined && v !== '')
      if (values.length === 0) return null
      return countBy(values)
    }

    for (const field of ['department', 'dept_code', 'category', 'contractor', 'door', 'punch_type_description', 'process_status']) {
      const counts = dimension(field)
      if (!counts) continue
      const shown = counts.slice(0, 6).map(([value, count]) => `${value} (${count})`).join(', ')
      console.log(`  ${field.padEnd(16)}: ${counts.length} distinct — ${shown}${counts.length > 6 ? ', …' : ''}`)
    }

    const timeless = sheet.records.filter((r) => (sheet.sourceSheet === 'CONTRACT' ? r.swipe_time : r.start_time) === null)
    if (timeless.length > 0) console.log('  rows with no time:', timeless.length)

    const timeField = sheet.sourceSheet === 'CONTRACT' ? 'swipe_time' : 'start_time'
    const dateField = sheet.sourceSheet === 'CONTRACT' ? 'swipe_date' : 'punch_date'

    // Punch hour distribution. A canteen's meal peaks should be visible here; if
    // they are not, the time column may not mean what the name suggests.
    const hours = sheet.records.map((r) => r[timeField]).filter(Boolean).map((t) => t.slice(0, 2))
    if (hours.length > 0) {
      const byHour = countBy(hours).sort((a, b) => a[0].localeCompare(b[0]))
      console.log('  punches by hour :', byHour.map(([h, c]) => `${h}h:${c}`).join('  '))
    }

    // Repeat punches by the same employee on the same date. These are duplicate
    // CANDIDATES only: whether a second punch is a duplicate or a legitimate
    // second meal is a business rule nobody has confirmed yet.
    const perEmployeeDay = new Map()
    for (const record of sheet.records) {
      const key = record.source_employee_identifier + '|' + record[dateField]
      if (!perEmployeeDay.has(key)) perEmployeeDay.set(key, [])
      perEmployeeDay.get(key).push(record[timeField])
    }
    const repeats = [...perEmployeeDay.values()].filter((times) => times.length > 1)
    console.log('  employee-days with >1 punch:', repeats.length, 'of', perEmployeeDay.size,
      repeats.length > 0 ? `(max ${Math.max(...repeats.map((t) => t.length))} punches)` : '')

    // Same employee, same date, same minute: the strongest duplicate signal.
    let sameMinute = 0
    for (const times of perEmployeeDay.values()) {
      const minutes = times.filter(Boolean).map((t) => t.slice(0, 5))
      if (new Set(minutes).size < minutes.length) sameMinute++
    }
    console.log('  employee-days with two punches in one minute:', sameMinute)

    const hashes = countBy(sheet.records.map((r) => r.canonical_record_string))
    const repeated = hashes.filter(([, count]) => count > 1)
    console.log('  identical source rows:', repeated.length === 0 ? 'none' : `${repeated.length} group(s), ${repeated.reduce((a, [, c]) => a + c, 0)} rows`)

    console.log('  sample accepted record:')
    console.log('   ', JSON.stringify(maskRecord(sheet.records[0], unmasked)))
  }

  line()
  if (!parsed.ok) {
    console.log('Workbook failed validation — no payload built.')
    return
  }

  const payload = B.buildImportPayload(
    parsed,
    {
      gmailMessageId: 'manual-inspection',
      attachmentId: path.basename(file),
      attachmentName: path.basename(file),
      sender: null,
      subject: null,
      receivedAt: new Date(),
      fileSha256: null,
    },
    sha256,
  )

  console.log('PAYLOAD THAT WOULD BE WRITTEN')
  console.log(JSON.stringify(B.summarizePayload(payload), null, 2))
  console.log('\nInsert batches at 500 rows/request:',
    B.chunk(payload.contract_rows, 500).length, 'contract +',
    B.chunk(payload.executive_rows, 500).length, 'executive')
  line('=')
}

main().catch((error) => {
  console.error('FAILED:', error.message)
  process.exit(1)
})
