import { createClient, type SupabaseClient } from '@supabase/supabase-js'

type EnvLike = Record<string, string | undefined>

const REQUIRED_ENV = ['VITE_SUPABASE_URL', 'VITE_SUPABASE_ANON_KEY'] as const

/**
 * Lists the configuration values that are absent or blank.
 *
 * Kept pure and exported so the check is testable, and so a missing value
 * produces a readable screen rather than a module-level throw. Throwing here
 * would happen before React mounts, which shows the user a blank page.
 */
export function missingSupabaseEnv(env: EnvLike): string[] {
  return REQUIRED_ENV.filter((key) => {
    const value = env[key]
    return value === undefined || value === null || String(value).trim() === ''
  })
}

export const supabaseEnvMissing = missingSupabaseEnv(
  import.meta.env as unknown as EnvLike,
)

/**
 * Browser Supabase client. Carries the anon key only — every table it can reach
 * is protected by Row Level Security. The service-role key must never appear in
 * this bundle (PRD 6.1).
 *
 * Null when configuration is missing. The app renders the configuration screen
 * instead of mounting anything that would use it.
 */
export const supabase: SupabaseClient =
  supabaseEnvMissing.length === 0
    ? createClient(
        String(import.meta.env.VITE_SUPABASE_URL),
        String(import.meta.env.VITE_SUPABASE_ANON_KEY),
        {
          auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
        },
      )
    : (null as unknown as SupabaseClient)
