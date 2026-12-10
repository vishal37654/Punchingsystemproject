import { createClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY

if (!url || !anonKey) {
  throw new Error(
    'Missing VITE_SUPABASE_URL or VITE_SUPABASE_ANON_KEY. Copy .env.example to apps/web/.env and fill in the public project values.',
  )
}

/**
 * Browser Supabase client. Carries the anon key only — every table it can reach
 * is protected by Row Level Security. The service-role key must never appear in
 * this bundle (PRD 6.1).
 */
export const supabase = createClient(url, anonKey, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
})
