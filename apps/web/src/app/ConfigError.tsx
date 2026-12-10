/** Shown instead of the app when required configuration is missing. */
export function ConfigError({ missing }: { missing: string[] }) {
  return (
    <div className="grid min-h-dvh place-items-center bg-slate-100 p-6">
      <div className="w-full max-w-xl rounded-xl border border-amber-300 bg-white p-6 shadow-sm">
        <h1 className="text-lg font-semibold text-slate-900">Configuration incomplete</h1>
        <p className="mt-2 text-sm text-slate-700">
          The app cannot start because these values are missing from{' '}
          <code className="rounded bg-slate-100 px-1">apps/web/.env</code>:
        </p>

        <ul className="mt-3 space-y-1">
          {missing.map((key) => (
            <li key={key} className="font-mono text-sm text-red-700">
              {key}
            </li>
          ))}
        </ul>

        <ol className="mt-4 list-decimal space-y-1 pl-5 text-sm text-slate-700">
          <li>In Supabase, open Settings → API Keys.</li>
          <li>
            Copy the <strong>anon / publishable</strong> key — not{' '}
            <code className="rounded bg-slate-100 px-1">service_role</code>, which must never be
            used here.
          </li>
          <li>
            Paste it into <code className="rounded bg-slate-100 px-1">apps/web/.env</code>.
          </li>
          <li>
            Restart the dev server. Vite reads <code className="rounded bg-slate-100 px-1">.env</code>{' '}
            only at startup, so an edit while it runs changes nothing.
          </li>
        </ol>

        <p className="mt-4 text-xs text-slate-500">
          Both values are public. Database access is controlled by Row Level Security, not by
          keeping them secret.
        </p>
      </div>
    </div>
  )
}
