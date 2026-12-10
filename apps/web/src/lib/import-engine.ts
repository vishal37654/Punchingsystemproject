/**
 * The workbook import rules, running in the browser.
 *
 * Normalize.js, Parse.js and Batch.js are the Apps Script ingestion runtime.
 * They are plain function declarations sharing one global scope, with a
 * CommonJS footer so `node --test` can reach them — neither ES modules nor
 * something a bundler can import directly.
 *
 * Rather than port 500 lines of logic already tested against the real workbook
 * (710 of 710 rows accepted, counts reconciling), this loads the three sources
 * verbatim and evaluates them in one shared scope, which is exactly the
 * environment Apps Script gives them. One copy of the rules, three runtimes.
 *
 * The cost is a `new Function` call, so a page served under a Content Security
 * Policy without 'unsafe-eval' would need the parse moved to a worker or a
 * build step. Nothing here is user-controlled: the three sources are bundled
 * at build time by `?raw`, not fetched.
 */

import batchSource from '../../../../automation/apps-script/Batch.js?raw'
import normalizeSource from '../../../../automation/apps-script/Normalize.js?raw'
import parseSource from '../../../../automation/apps-script/Parse.js?raw'

export type SourceSheet = 'CONTRACT' | 'EXECUTIVE'

export type ParsedRecord = {
  source_row_number: number
  canonical_record_string: string
  [key: string]: unknown
}

export type Rejection = {
  source_row_number: number
  error_code: string
  error_message: string
}

export type ParsedSheet = {
  sourceSheet: SourceSheet
  headerRowIndex: number
  counts: { total: number; accepted: number; rejected: number; blank: number }
  records: ParsedRecord[]
  rejected: Rejection[]
  errors: { error_code: string; error_message: string }[]
}

export type ParsedWorkbook = {
  ok: boolean
  schemaVersion: string
  sheets: Partial<Record<SourceSheet, ParsedSheet>>
  errors: { error_code: string; error_message: string }[]
}

export type ImportBatchRow = {
  source_filename: string | null
  file_sha256: string | null
  schema_version: string
  contract_rows_total: number
  contract_rows_accepted: number
  executive_rows_total: number
  executive_rows_accepted: number
  rows_rejected: number
  rows_blank: number
}

export type ImportPayload = {
  email_import: null | Record<string, unknown>
  import_batch: ImportBatchRow
  contract_rows: Record<string, unknown>[]
  executive_rows: Record<string, unknown>[]
  processing_errors: {
    source_sheet: SourceSheet
    source_row_number: number | null
    error_code: string
    error_message: string
  }[]
}

type Engine = {
  SCHEMA_VERSION: string
  parseWorkbook: (sheets: Record<string, unknown[][]>) => ParsedWorkbook
  buildImportPayload: (
    workbook: ParsedWorkbook,
    context: Record<string, unknown>,
    hashFn: (text: string) => string,
  ) => ImportPayload
  chunk: <T>(rows: T[], size: number) => T[][]
}

/** One scope holding all three sources, as under Apps Script. */
const engine: Engine = new Function(
  `${normalizeSource}\n${parseSource}\n${batchSource}
   return { SCHEMA_VERSION, parseWorkbook, buildImportPayload, chunk };`,
)() as Engine

export const { SCHEMA_VERSION, parseWorkbook, chunk } = engine

async function sha256Hex(text: string): Promise<string> {
  const bytes = new TextEncoder().encode(text)
  const digest = await crypto.subtle.digest('SHA-256', bytes)
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
}

/** SHA-256 of a file's bytes, for import_batches.file_sha256. */
export async function fileSha256(file: Blob): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', await file.arrayBuffer())
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
}

/**
 * Builds the payload for a workbook an administrator uploaded.
 *
 * buildRows hashes each row through a synchronous callback, and the browser's
 * only SHA-256 is async. The parser has already stored every row's canonical
 * string, so they are all hashed up front and the callback becomes a lookup.
 * That keeps the digest identical to the one Apps Script computes, instead of
 * substituting a weaker hash that happens to be synchronous.
 */
export async function buildManualPayload(
  parsed: ParsedWorkbook,
  file: { name: string; sha256: string },
): Promise<ImportPayload> {
  const canonical = new Set<string>()
  for (const sheet of Object.values(parsed.sheets)) {
    for (const record of sheet?.records ?? []) canonical.add(record.canonical_record_string)
  }

  const hashes = new Map<string, string>()
  await Promise.all(
    [...canonical].map(async (text) => {
      hashes.set(text, await sha256Hex(text))
    }),
  )

  return engine.buildImportPayload(
    parsed,
    { source: 'MANUAL', attachmentName: file.name, fileSha256: file.sha256 },
    (text) => {
      const hash = hashes.get(text)
      if (!hash) throw new Error('Row was not hashed before the payload was built')
      return hash
    },
  )
}
