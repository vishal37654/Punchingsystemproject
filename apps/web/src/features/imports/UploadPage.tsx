/**
 * Manual workbook upload.
 *
 * The scheduled Gmail job is blocked on the open questions in PRD 19, so this
 * is how data gets in until then: an administrator picks the workbook, sees
 * exactly what would be written, and decides.
 *
 * Nothing is written before that decision. Parsing happens entirely in the
 * browser, so the preview costs nothing and a workbook that fails validation
 * never reaches the database.
 */

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useRef, useState } from 'react'

import { useAuth } from '@/features/auth/AuthProvider'
import {
  type ImportPayload,
  type ParsedWorkbook,
  buildManualPayload,
  chunk,
  fileSha256,
  parseWorkbook,
} from '@/lib/import-engine'
import { supabase } from '@/lib/supabase'
import { formatCount } from '@/lib/utils'
import { readWorkbook } from '@/lib/workbook-reader'

/** Rows per insert. Postgres is fine with far more; this keeps one failure
 *  small and gives the progress bar something to report. */
const INSERT_CHUNK = 500

type Preview = {
  fileName: string
  fileSha256: string
  parsed: ParsedWorkbook
  payload: ImportPayload
}

function Stat({ label, value, tone }: { label: string; value: string; tone?: 'warn' }) {
  return (
    <div className="rounded-lg border border-slate-200 bg-white px-3 py-2">
      <p className="text-xs uppercase tracking-wide text-slate-500">{label}</p>
      <p className={`text-lg font-semibold ${tone === 'warn' ? 'text-amber-700' : 'text-slate-900'}`}>
        {value}
      </p>
    </div>
  )
}

export function UploadPage() {
  const { session, permissions } = useAuth()
  const queryClient = useQueryClient()
  const fileInput = useRef<HTMLInputElement>(null)

  const [preview, setPreview] = useState<Preview | null>(null)
  const [readError, setReadError] = useState<string | null>(null)
  const [reading, setReading] = useState(false)
  const [progress, setProgress] = useState<string | null>(null)

  const mayImport = permissions.has('imports.retry')

  /** Earlier batches with the same bytes. Not a block — PRD 10.2 wants a
   *  reviewed duplicate-file decision, not a unique constraint. */
  const { data: priorBatches } = useQuery({
    queryKey: ['batches-with-sha', preview?.fileSha256],
    enabled: Boolean(preview?.fileSha256),
    queryFn: async () => {
      const { data, error } = await supabase
        .from('import_batches')
        .select('id, created_at, status, source_filename')
        .eq('file_sha256', preview!.fileSha256)
        .order('created_at', { ascending: false })
      if (error) throw error
      return data
    },
  })

  async function onFile(file: File) {
    setReadError(null)
    setPreview(null)
    setReading(true)
    try {
      const [sheets, sha] = await Promise.all([readWorkbook(file), fileSha256(file)])
      const parsed = parseWorkbook(sheets)

      if (!parsed.ok) {
        setReadError(
          parsed.errors.map((e) => `${e.error_code}: ${e.error_message}`).join('\n') ||
            'The workbook did not pass validation.',
        )
        return
      }

      const payload = await buildManualPayload(parsed, { name: file.name, sha256: sha })
      setPreview({ fileName: file.name, fileSha256: sha, parsed, payload })
    } catch (error) {
      setReadError(error instanceof Error ? error.message : String(error))
    } finally {
      setReading(false)
    }
  }

  const importRows = useMutation({
    mutationFn: async (ready: Preview) => {
      const { payload } = ready
      const userId = session?.user.id
      if (!userId) throw new Error('No session')

      // IMPORTING from the start: the raw-row policies only accept rows against
      // a batch of the user's own that has not been completed yet.
      setProgress('Creating the batch…')
      const { data: batch, error: batchError } = await supabase
        .from('import_batches')
        .insert({ ...payload.import_batch, status: 'IMPORTING', started_by: userId })
        .select('id')
        .single()
      if (batchError) throw batchError

      const batchId = batch.id as string

      try {
        const tables = [
          { table: 'contract_punch_raw', rows: payload.contract_rows },
          { table: 'executive_punch_raw', rows: payload.executive_rows },
        ]

        for (const { table, rows } of tables) {
          const parts = chunk(rows, INSERT_CHUNK)
          for (let i = 0; i < parts.length; i++) {
            setProgress(`${table}: ${i * INSERT_CHUNK + parts[i].length} of ${rows.length}`)
            const { error } = await supabase
              .from(table)
              .insert(parts[i].map((row) => ({ ...row, import_batch_id: batchId })))
            if (error) throw error
          }
        }

        if (payload.processing_errors.length > 0) {
          setProgress('Recording rejected rows…')
          for (const part of chunk(payload.processing_errors, INSERT_CHUNK)) {
            const { error } = await supabase
              .from('processing_errors')
              .insert(part.map((row) => ({ ...row, import_batch_id: batchId })))
            if (error) throw error
          }
        }

        // Raw rows are layer one. The analytics read punch_events, so without
        // this the import finishes and every number stays at zero.
        setProgress('Normalizing into punch events…')
        const { data: normalized, error: normalizeError } = await supabase
          .rpc('normalize_import_batch', { p_batch_id: batchId })
          .single<{ contract_events: number; executive_events: number; unmapped: number }>()
        if (normalizeError) throw normalizeError

        const { error: doneError } = await supabase
          .from('import_batches')
          .update({ status: 'COMPLETED', completed_at: new Date().toISOString() })
          .eq('id', batchId)
        if (doneError) throw doneError

        return {
          batchId,
          rows: payload.contract_rows.length + payload.executive_rows.length,
          events: normalized.contract_events + normalized.executive_events,
          unmapped: normalized.unmapped,
        }
      } catch (error) {
        // Leave the failed batch in place rather than deleting it: a partial
        // import that nobody can see is worse than one that is labelled.
        await supabase.from('import_batches').update({ status: 'FAILED' }).eq('id', batchId)
        throw error
      }
    },
    onSuccess: () => {
      setProgress(null)
      setPreview(null)
      if (fileInput.current) fileInput.current.value = ''
      void queryClient.invalidateQueries({ queryKey: ['dashboard-summary'] })
    },
    onError: () => setProgress(null),
  })

  const contract = preview?.parsed.sheets.CONTRACT
  const executive = preview?.parsed.sheets.EXECUTIVE
  const rejections = preview?.payload.processing_errors ?? []
  const totalRows = (preview?.payload.contract_rows.length ?? 0) + (preview?.payload.executive_rows.length ?? 0)

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-xl font-semibold text-slate-900">Upload workbook</h1>
        <p className="text-sm text-slate-500">
          Reads the file in your browser and shows what would be written. Nothing is saved until you
          choose to import.
        </p>
      </header>

      <div className="rounded-xl border border-slate-200 bg-white p-4">
        <label className="block text-sm font-medium text-slate-700" htmlFor="workbook">
          Excel workbook (.xlsx)
        </label>
        <input
          ref={fileInput}
          id="workbook"
          type="file"
          accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
          disabled={reading || importRows.isPending}
          className="mt-2 block w-full text-sm text-slate-700 file:mr-3 file:rounded-md file:border-0 file:bg-slate-900 file:px-3 file:py-2 file:text-sm file:text-white disabled:opacity-50"
          onChange={(event) => {
            const file = event.target.files?.[0]
            if (file) void onFile(file)
          }}
        />
        {reading && <p className="mt-2 text-sm text-slate-500">Reading and parsing…</p>}
      </div>

      {readError && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 p-4">
          <p className="text-sm font-medium text-rose-800">This workbook was not accepted</p>
          <pre className="mt-1 whitespace-pre-wrap text-sm text-rose-700">{readError}</pre>
        </div>
      )}

      {importRows.isError && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 p-4">
          <p className="text-sm font-medium text-rose-800">The import failed</p>
          <p className="mt-1 text-sm text-rose-700">
            {importRows.error instanceof Error ? importRows.error.message : String(importRows.error)}
          </p>
          <p className="mt-1 text-xs text-rose-600">
            The batch is marked FAILED. Any rows already written stay attached to it.
          </p>
        </div>
      )}

      {importRows.isSuccess && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4">
          <p className="text-sm font-medium text-emerald-800">
            Imported {formatCount(importRows.data.rows)} rows and created{' '}
            {formatCount(importRows.data.events)} punch events.
          </p>
          {importRows.data.unmapped > 0 && (
            <p className="mt-1 text-xs text-emerald-700">
              {formatCount(importRows.data.unmapped)} of them are not yet linked to an employee
              record. They stay visible and counted; employee mapping is a later milestone, and
              nothing is matched by name.
            </p>
          )}
          <p className="mt-1 text-xs text-emerald-700">Batch {importRows.data.batchId}</p>
        </div>
      )}

      {preview && (
        <div className="space-y-4 rounded-xl border border-slate-200 bg-white p-4">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">{preview.fileName}</h2>
            <p className="font-mono text-xs text-slate-500">sha256 {preview.fileSha256.slice(0, 16)}…</p>
          </div>

          {priorBatches && priorBatches.length > 0 && (
            <div className="rounded-lg border border-amber-200 bg-amber-50 p-3">
              <p className="text-sm font-medium text-amber-900">
                These exact bytes were imported before
              </p>
              <ul className="mt-1 space-y-0.5 text-xs text-amber-800">
                {priorBatches.map((b) => (
                  <li key={b.id}>
                    {new Date(b.created_at).toLocaleString()} — {b.status}
                  </li>
                ))}
              </ul>
              <p className="mt-1 text-xs text-amber-700">
                Importing again creates a second batch and duplicate punch rows. Duplicates are
                flagged for review, never deleted automatically.
              </p>
            </div>
          )}

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Stat label="CONTRACT accepted" value={formatCount(contract?.counts.accepted ?? 0)} />
            <Stat label="EXECUTIVE accepted" value={formatCount(executive?.counts.accepted ?? 0)} />
            <Stat
              label="Rejected"
              value={formatCount((contract?.counts.rejected ?? 0) + (executive?.counts.rejected ?? 0))}
              tone="warn"
            />
            <Stat
              label="Blank"
              value={formatCount((contract?.counts.blank ?? 0) + (executive?.counts.blank ?? 0))}
            />
          </div>

          <p className="text-xs text-slate-500">
            Source rows {formatCount((contract?.counts.total ?? 0) + (executive?.counts.total ?? 0))} =
            accepted {formatCount(totalRows)} + rejected{' '}
            {formatCount((contract?.counts.rejected ?? 0) + (executive?.counts.rejected ?? 0))} + blank{' '}
            {formatCount((contract?.counts.blank ?? 0) + (executive?.counts.blank ?? 0))}. A row count
            is not a meal count.
          </p>

          {rejections.length > 0 && (
            <details className="rounded-lg border border-slate-200 p-3">
              <summary className="cursor-pointer text-sm font-medium text-slate-700">
                {formatCount(rejections.length)} rejected rows
              </summary>
              <ul className="mt-2 max-h-64 space-y-1 overflow-y-auto text-xs text-slate-600">
                {rejections.slice(0, 200).map((r, i) => (
                  <li key={i}>
                    <span className="font-mono">{r.source_sheet}</span> row {r.source_row_number ?? '—'}{' '}
                    <span className="font-mono text-rose-700">{r.error_code}</span> {r.error_message}
                  </li>
                ))}
                {rejections.length > 200 && (
                  <li className="text-slate-400">…and {formatCount(rejections.length - 200)} more</li>
                )}
              </ul>
            </details>
          )}

          <div className="flex items-center gap-3 border-t border-slate-200 pt-3">
            <button
              type="button"
              disabled={!mayImport || importRows.isPending || totalRows === 0}
              onClick={() => importRows.mutate(preview)}
              className="rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white disabled:opacity-40"
            >
              {importRows.isPending ? 'Importing…' : `Import ${formatCount(totalRows)} rows`}
            </button>
            {progress && <span className="text-sm text-slate-500">{progress}</span>}
            {!mayImport && (
              <span className="text-sm text-amber-700">
                You can preview this file but not import it.
              </span>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
