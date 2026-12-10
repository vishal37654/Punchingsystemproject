/**
 * The account menu: who you are, your picture, and the way out.
 *
 * Sign out lives here and nowhere else now. One exit, in the place every other
 * application of this shape puts it, rather than a link in the sidebar that a
 * long page could push off screen.
 *
 * The picture is stored in the avatars bucket under a folder named after the
 * user id, and the pointer is written by set_my_avatar(), which touches one
 * column of the caller's own row. The browser never updates profiles directly
 * - letting it would have meant letting it write is_active too.
 */

import { Camera, LogOut, Mail, Shield, Trash2, User } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'

import { useAuth } from '@/features/auth/AuthProvider'
import { supabase } from '@/lib/supabase'
import { cn } from '@/lib/utils'

const MAX_BYTES = 2 * 1024 * 1024
const ACCEPTED = ['image/png', 'image/jpeg', 'image/webp']

function Initial({ name, className }: { name: string; className?: string }) {
  return (
    <span
      className={cn(
        'grid place-items-center rounded-full bg-accent-600 font-bold text-white',
        className,
      )}
    >
      {name.slice(0, 1).toUpperCase()}
    </span>
  )
}

function Row({
  icon: Icon,
  label,
  value,
}: {
  icon: typeof Mail
  label: string
  value: string
}) {
  return (
    <div className="flex items-center gap-3 px-4 py-2.5">
      <Icon className="size-4 shrink-0 text-accent-600" aria-hidden />
      <span className="text-xs text-slate-500">{label}</span>
      <span className="ml-auto max-w-44 truncate text-xs font-medium text-slate-800" title={value}>
        {value}
      </span>
    </div>
  )
}

export function AccountMenu() {
  const { session, profile, permissions, signOut, refreshProfile } = useAuth()
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const wrapper = useRef<HTMLDivElement>(null)
  const fileInput = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (!open) return
    const onPointerDown = (event: PointerEvent) => {
      if (!wrapper.current?.contains(event.target as Node)) setOpen(false)
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false)
    }
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [open])

  const name = profile?.display_name ?? session?.user.email ?? 'Account'
  // Permissions are the account's real shape; the highest one it holds is the
  // honest label, rather than a role name the UI would have to fetch and could
  // then disagree with what the database actually allows.
  const level = permissions.has('roles.manage')
    ? 'Super Administrator'
    : permissions.has('users.manage')
      ? 'Administrator'
      : permissions.has('imports.retry')
        ? 'Operator'
        : permissions.has('analytics.view')
          ? 'Manager'
          : 'Viewer'

  const upload = async (file: File) => {
    setError(null)
    if (!session) return
    if (!ACCEPTED.includes(file.type)) {
      setError('Use a PNG, JPEG or WebP image.')
      return
    }
    if (file.size > MAX_BYTES) {
      setError('That image is over 2 MB.')
      return
    }

    setBusy(true)
    try {
      // One file per user, overwritten. A cache-busting query keeps the <img>
      // from showing the previous picture after a replacement.
      const extension = file.type === 'image/png' ? 'png' : file.type === 'image/webp' ? 'webp' : 'jpg'
      const path = `${session.user.id}/avatar.${extension}`
      const { error: uploadError } = await supabase.storage
        .from('avatars')
        .upload(path, file, { upsert: true, contentType: file.type })
      if (uploadError) throw uploadError

      const { data } = supabase.storage.from('avatars').getPublicUrl(path)
      const { error: rpcError } = await supabase.rpc('set_my_avatar', {
        p_url: data.publicUrl,
      })
      if (rpcError) throw rpcError
      await refreshProfile()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setBusy(false)
    }
  }

  const removeImage = async () => {
    if (!session) return
    setBusy(true)
    setError(null)
    try {
      await supabase.storage
        .from('avatars')
        .remove([
          `${session.user.id}/avatar.png`,
          `${session.user.id}/avatar.jpg`,
          `${session.user.id}/avatar.webp`,
        ])
      const { error: rpcError } = await supabase.rpc('set_my_avatar', { p_url: null })
      if (rpcError) throw rpcError
      await refreshProfile()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div ref={wrapper} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="dialog"
        aria-expanded={open}
        className="flex items-center gap-2.5 rounded-xl bg-white py-1.5 pl-1.5 pr-3 text-left shadow-[0_1px_2px_rgb(15_23_42/0.04),0_6px_18px_-10px_rgb(15_23_42/0.25)]"
      >
        {profile?.avatar_url ? (
          <img
            src={profile.avatar_url}
            alt=""
            className="size-8 rounded-full object-cover"
          />
        ) : (
          <Initial name={name} className="size-8 text-xs" />
        )}
        <span className="hidden sm:block">
          <span className="block max-w-32 truncate text-xs font-semibold text-slate-800">
            {name}
          </span>
          <span className="block text-[10px] text-slate-500">{level}</span>
        </span>
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Account"
          className="absolute right-0 z-40 mt-2 w-80 overflow-hidden rounded-2xl bg-white shadow-[0_24px_60px_-20px_rgb(15_23_42/0.35)]"
        >
          <div className="flex items-center gap-3 bg-accent-600 p-4 text-white">
            <span className="relative">
              {profile?.avatar_url ? (
                <img
                  src={profile.avatar_url}
                  alt=""
                  className="size-14 rounded-full object-cover ring-2 ring-white/70"
                />
              ) : (
                <Initial name={name} className="size-14 text-lg ring-2 ring-white/70" />
              )}
              <button
                type="button"
                onClick={() => fileInput.current?.click()}
                disabled={busy}
                aria-label="Upload a profile picture"
                title="Upload a profile picture"
                className="absolute -bottom-1 -right-1 grid size-7 place-items-center rounded-full bg-white text-accent-700 shadow disabled:opacity-60"
              >
                <Camera className="size-3.5" aria-hidden />
              </button>
            </span>
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold">{name}</p>
              <p className="text-xs text-white/80">{level}</p>
            </div>
          </div>

          <input
            ref={fileInput}
            type="file"
            accept={ACCEPTED.join(',')}
            className="sr-only"
            onChange={(e) => {
              const file = e.target.files?.[0]
              // Cleared so choosing the same file twice still fires a change.
              e.target.value = ''
              if (file) void upload(file)
            }}
          />

          <div className="divide-y divide-slate-100">
            <Row icon={User} label="Name" value={name} />
            <Row icon={Mail} label="Email" value={session?.user.email ?? '—'} />
            <Row icon={Shield} label="Access" value={level} />
          </div>

          {error && (
            <p role="alert" className="bg-rose-50 px-4 py-2 text-xs text-rose-800">
              {error}
            </p>
          )}

          <div className="flex gap-2 border-t border-slate-100 p-3">
            {profile?.avatar_url && (
              <button
                type="button"
                onClick={() => void removeImage()}
                disabled={busy}
                className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-slate-200 px-3 py-2 text-xs font-medium text-slate-600 hover:bg-slate-50 disabled:opacity-60"
              >
                <Trash2 className="size-3.5" aria-hidden />
                Remove image
              </button>
            )}
            <button
              type="button"
              onClick={() => void signOut()}
              className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-rose-600 px-3 py-2 text-xs font-semibold text-white hover:bg-rose-700"
            >
              <LogOut className="size-3.5" aria-hidden />
              Sign out
            </button>
          </div>

          <p className="px-4 pb-3 text-[10px] text-slate-400">
            PNG, JPEG or WebP, up to 2 MB. Visible to anyone who can open this app.
          </p>
        </div>
      )}
    </div>
  )
}
