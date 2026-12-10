import { describe, expect, it } from 'vitest'
import { missingSupabaseEnv } from '@/lib/supabase'

describe('missingSupabaseEnv', () => {
  it('reports nothing when both values are present', () => {
    expect(
      missingSupabaseEnv({ VITE_SUPABASE_URL: 'https://x.supabase.co', VITE_SUPABASE_ANON_KEY: 'key' }),
    ).toEqual([])
  })

  it('treats an empty or whitespace value as missing', () => {
    expect(
      missingSupabaseEnv({ VITE_SUPABASE_URL: 'https://x.supabase.co', VITE_SUPABASE_ANON_KEY: '' }),
    ).toEqual(['VITE_SUPABASE_ANON_KEY'])

    expect(
      missingSupabaseEnv({ VITE_SUPABASE_URL: '   ', VITE_SUPABASE_ANON_KEY: 'key' }),
    ).toEqual(['VITE_SUPABASE_URL'])
  })

  it('reports every missing value at once', () => {
    expect(missingSupabaseEnv({})).toEqual(['VITE_SUPABASE_URL', 'VITE_SUPABASE_ANON_KEY'])
  })
})
