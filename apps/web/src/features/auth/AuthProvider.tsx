import type { Session } from '@supabase/supabase-js'
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import { supabase } from '@/lib/supabase'
import type { Permission, Profile } from '@/types/permissions'

type AuthState = {
  session: Session | null
  profile: Profile | null
  permissions: Set<Permission>
  loading: boolean
  /** True when a session exists but the account has been disabled (AUTH-05). */
  disabled: boolean
  signIn: (email: string, password: string) => Promise<void>
  signOut: () => Promise<void>
  /** Re-reads the profile row, after the avatar changes. */
  refreshProfile: () => Promise<void>
}

const AuthContext = createContext<AuthState | null>(null)

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [session, setSession] = useState<Session | null>(null)
  const [profile, setProfile] = useState<Profile | null>(null)
  const [permissions, setPermissions] = useState<Set<Permission>>(new Set())
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let cancelled = false

    supabase.auth.getSession().then(({ data }) => {
      if (!cancelled) setSession(data.session)
    })

    const { data: sub } = supabase.auth.onAuthStateChange((_event, next) => {
      setSession(next)
    })

    return () => {
      cancelled = true
      sub.subscription.unsubscribe()
    }
  }, [])

  useEffect(() => {
    if (!session) {
      setProfile(null)
      setPermissions(new Set())
      setLoading(false)
      return
    }

    let cancelled = false
    setLoading(true)

    // Both reads are RLS-protected: a user can only ever see their own row.
    Promise.all([
      supabase
        .from('profiles')
        .select('id, display_name, is_active, avatar_url')
        .eq('id', session.user.id)
        .maybeSingle(),
      supabase.rpc('get_my_permissions'),
    ])
      .then(([profileResult, permissionResult]) => {
        if (cancelled) return
        setProfile((profileResult.data as Profile | null) ?? null)
        const codes = (permissionResult.data as { code: Permission }[] | null) ?? []
        setPermissions(new Set(codes.map((row) => row.code)))
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })

    return () => {
      cancelled = true
    }
  }, [session])

  const signIn = useCallback(async (email: string, password: string) => {
    const { error } = await supabase.auth.signInWithPassword({ email, password })
    if (error) throw error
  }, [])

  const signOut = useCallback(async () => {
    await supabase.auth.signOut()
  }, [])

  const refreshProfile = useCallback(async () => {
    if (!session) return
    const { data } = await supabase
      .from('profiles')
      .select('id, display_name, is_active, avatar_url')
      .eq('id', session.user.id)
      .maybeSingle()
    setProfile((data as Profile | null) ?? null)
  }, [session])

  // A missing profile row is treated as disabled: fail closed, never open.
  const disabled = Boolean(session) && !loading && profile?.is_active !== true

  const value = useMemo<AuthState>(
    () => ({ session, profile, permissions, loading, disabled, signIn, signOut, refreshProfile }),
    [session, profile, permissions, loading, disabled, signIn, signOut, refreshProfile],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth() {
  const context = useContext(AuthContext)
  if (!context) throw new Error('useAuth must be used inside <AuthProvider>')
  return context
}

/** Convenience check for conditional rendering only. */
export function usePermission(permission: Permission) {
  return useAuth().permissions.has(permission)
}
