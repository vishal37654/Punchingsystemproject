/**
 * Reads an .xlsx file into the 2D arrays the parser expects.
 *
 * Deliberately identical to automation/inspect-workbook.mjs: the same library
 * and the same cell handling, so a workbook that passes `npm run inspect`
 * behaves the same way here. Divergence between the two readers would be
 * invisible until a number came out wrong.
 */

import ExcelJS from 'exceljs'

/**
 * Excel stores wall-clock dates. ExcelJS hands them back as Date objects built
 * from UTC, so the UTC components are the authored values; reading them with
 * local getters would shift the day in any negative-offset timezone.
 *
 * A time-only cell comes back on the 1899-12-30 epoch, which is why the ISO
 * string is passed through rather than reformatted here — parseSourceTime
 * reads the clock digits straight out of it.
 */
function cellValue(cell: ExcelJS.Cell): unknown {
  const v = cell.value
  if (v === null || v === undefined) return null
  if (v instanceof Date) {
    const iso = v.toISOString()
    return iso.endsWith('T00:00:00.000Z') ? iso.slice(0, 10) : iso
  }
  if (typeof v === 'object') {
    const o = v as unknown as Record<string, unknown>
    if ('text' in o) return o.text
    if ('richText' in o) return (o.richText as { text: string }[]).map((r) => r.text).join('')
    if ('result' in o) return o.result
    if ('hyperlink' in o) return o.text ?? o.hyperlink
    return String(v)
  }
  return v
}

function sheetToRows(worksheet: ExcelJS.Worksheet): unknown[][] {
  const width = Math.max(worksheet.columnCount, 1)
  const rows: unknown[][] = []
  worksheet.eachRow({ includeEmpty: true }, (row) => {
    const cells: unknown[] = []
    for (let c = 1; c <= width; c++) cells.push(cellValue(row.getCell(c)))
    rows.push(cells)
  })
  return rows
}

export async function readWorkbook(file: File): Promise<Record<string, unknown[][]>> {
  const workbook = new ExcelJS.Workbook()
  await workbook.xlsx.load(await file.arrayBuffer())

  const sheets: Record<string, unknown[][]> = {}
  workbook.eachSheet((worksheet) => {
    sheets[worksheet.name] = sheetToRows(worksheet)
  })
  return sheets
}
