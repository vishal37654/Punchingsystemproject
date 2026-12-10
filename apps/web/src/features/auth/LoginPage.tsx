/**
 * Sign in: a brand panel and a form, side by side.
 *
 * The left panel is the customer's, the right is the application's. On a
 * narrow screen the panel drops away entirely and the form takes the page -
 * a decorative half-screen is the first thing to go when there is no room.
 *
 * The photograph comes from the database - app_branding.login_image, one row
 * that anon may read because this screen runs before anyone has an identity.
 * That is what makes it work on a deploy: brand/ is gitignored, so a clean
 * checkout has no file, but every environment has the database. A file at
 * /brand/login.jpg still wins when it is there, which keeps local work
 * offline and instant.
 *
 * With neither, the panel is the gradient alone - a finished design rather
 * than a gap. No artwork is invented here, and the mark is never recoloured;
 * on a blue panel it sits on its own white plate instead.
 */

import { zodResolver } from '@hookform/resolvers/zod'
import { useQuery } from '@tanstack/react-query'
import { BarChart3, Eye, EyeOff, LineChart, Lock, LogIn, Mail, Utensils } from 'lucide-react'
import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { Navigate, useLocation } from 'react-router-dom'
import { z } from 'zod'

import { Logo } from '@/components/Logo'
import { supabase } from '@/lib/supabase'
import { useAuth } from './AuthProvider'

const schema = z.object({
  email: z.string().min(1, 'Email is required').email('Enter a valid email address'),
  password: z.string().min(1, 'Password is required'),
})

type FormValues = z.infer<typeof schema>

const FEATURES = [
  { icon: BarChart3, lines: ['Track', 'punches'] },
  { icon: Utensils, lines: ['Monitor', 'canteen usage'] },
  { icon: LineChart, lines: ['Generate', 'reports'] },
]

/** The panel photograph: the local file first, then the row in the database,
 *  then nothing. Each step is skipped the moment it fails to load, so a
 *  missing file or an empty column costs a gradient and no error. */
function PanelPhoto() {
  const [fileFailed, setFileFailed] = useState(false)

  const stored = useQuery({
    queryKey: ['branding'],
    // Only asked for once the local file is known to be absent, and never
    // refetched: a building does not change while you are signing in.
    enabled: fileFailed,
    staleTime: Infinity,
    retry: false,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('app_branding')
        .select('login_image')
        .maybeSingle()
      if (error) throw error
      return data?.login_image ?? null
    },
  })

  const src = fileFailed ? stored.data : '/brand/login.jpg'
  if (!src) return null

  return (
    <img
      src={src}
      alt=""
      aria-hidden
      onError={() => setFileFailed(true)}
      className="absolute inset-0 size-full object-cover"
    />
  )
}

/** A field with its glyph inside the box. The label stays in the DOM for
 *  screen readers; the placeholder is for the eye only. */
function Field({
  id,
  label,
  icon: Icon,
  error,
  children,
}: {
  id: string
  label: string
  icon: typeof Mail
  error?: string
  children: React.ReactNode
}) {
  return (
    <div>
      <label htmlFor={id} className="sr-only">
        {label}
      </label>
      <div className="relative">
        <Icon
          className="pointer-events-none absolute left-3.5 top-1/2 size-5 -translate-y-1/2 text-accent-600"
          aria-hidden
        />
        {children}
      </div>
      {error && (
        <p className="mt-1 px-1 text-xs text-red-700" role="alert">
          {error}
        </p>
      )}
    </div>
  )
}

const FIELD_CLASS =
  'w-full rounded-xl border border-slate-200 bg-white py-3 pl-11 pr-11 text-sm text-slate-900 placeholder:text-slate-400 focus:border-accent-500 focus:outline-none focus:ring-2 focus:ring-accent-100'

export function LoginPage() {
  const { session, signIn } = useAuth()
  const location = useLocation()
  const [formError, setFormError] = useState<string | null>(null)
  const [showPassword, setShowPassword] = useState(false)

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: { email: '', password: '' },
  })

  if (session) {
    const from = (location.state as { from?: string } | null)?.from
    return <Navigate to={from ?? '/'} replace />
  }

  const onSubmit = async (values: FormValues) => {
    setFormError(null)
    try {
      await signIn(values.email, values.password)
    } catch {
      // Deliberately generic: never reveal whether the address exists.
      setFormError('Invalid email or password.')
    }
  }

  return (
    <div className="min-h-dvh bg-white lg:grid lg:grid-cols-[1.05fr_1fr]">
      {/* Brand panel */}
      <aside className="relative hidden overflow-hidden bg-gradient-to-br from-accent-500 via-accent-600 to-[#06306f] px-12 py-14 text-white lg:flex lg:flex-col">
        <PanelPhoto />
        <div
          aria-hidden
          // Heavy enough that white type clears 4.5:1 over the brightest part
          // of the photograph - the sky - not just over the dark lower half.
          className="absolute inset-0 bg-gradient-to-br from-accent-600/92 via-accent-600/80 to-[#052a62]/97"
        />
        <div className="relative flex h-full flex-col">
          <Logo
            className="h-14 max-w-72 rounded-xl bg-[#ffffff] p-2.5 shadow-lg ring-1 ring-black/5"
            wordmark={
              <span className="font-display text-2xl font-extrabold tracking-tight">
                ASHOK LEYLAND
              </span>
            }
          />

          <div className="mt-auto">
            <h1 className="font-display text-5xl font-extrabold leading-[1.05] tracking-tight">
              Canteen Punching
              <span className="block text-accent-100">Management System</span>
            </h1>
            <p className="mt-5 text-lg font-medium text-white/90">
              Smarter insights. Better decisions.
            </p>
            <span className="mt-6 block h-1 w-24 rounded-full bg-white/60" aria-hidden />

            <ul className="mt-10 flex items-start divide-x divide-white/25 text-sm">
              {FEATURES.map(({ icon: Icon, lines }) => (
                <li key={lines.join(' ')} className="px-7 first:pl-0">
                  <Icon className="mb-2 size-6" aria-hidden />
                  {lines.map((line) => (
                    <span key={line} className="block leading-tight text-white/90">
                      {line}
                    </span>
                  ))}
                </li>
              ))}
            </ul>
          </div>
        </div>
      </aside>

      {/* Form panel */}
      <main className="flex min-h-dvh flex-col justify-center bg-gradient-to-b from-white to-accent-50/60 px-6 py-10">
        {/* The mark on small screens, where the panel that carries it is gone. */}
        <Logo
          className="mx-auto mb-8 h-10 lg:hidden"
          wordmark={
            <p className="mb-8 text-center font-display text-lg font-extrabold text-accent-600">
              ASHOK LEYLAND
            </p>
          }
        />

        <div className="mx-auto w-full max-w-md rounded-3xl bg-white p-8 shadow-[0_24px_70px_-30px_rgb(10_82_186/0.45)] ring-1 ring-slate-100 sm:p-10">
          <span
            aria-hidden
            className="mx-auto grid size-16 place-items-center rounded-full bg-accent-50 text-accent-600"
          >
            <Utensils className="size-8" />
          </span>
          <h2 className="mt-5 text-center font-display text-3xl font-bold text-slate-900">
            Welcome back
          </h2>
          <p className="mt-1.5 text-center text-sm text-slate-500">
            Sign in to access your dashboard
          </p>

          <form className="mt-8 space-y-4" onSubmit={handleSubmit(onSubmit)} noValidate>
            <Field id="email" label="Email address" icon={Mail} error={errors.email?.message}>
              <input
                id="email"
                type="email"
                autoComplete="username"
                placeholder="Email address"
                aria-invalid={Boolean(errors.email)}
                {...register('email')}
                className={FIELD_CLASS}
              />
            </Field>

            <Field id="password" label="Password" icon={Lock} error={errors.password?.message}>
              <input
                id="password"
                type={showPassword ? 'text' : 'password'}
                autoComplete="current-password"
                placeholder="Password"
                aria-invalid={Boolean(errors.password)}
                {...register('password')}
                className={FIELD_CLASS}
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                aria-pressed={showPassword}
                className="absolute right-3 top-1/2 -translate-y-1/2 rounded-lg p-1.5 text-slate-400 transition hover:text-accent-600"
              >
                {showPassword ? (
                  <EyeOff className="size-5" aria-hidden />
                ) : (
                  <Eye className="size-5" aria-hidden />
                )}
              </button>
            </Field>

            {formError && (
              <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-800">
                {formError}
              </p>
            )}

            <button
              type="submit"
              disabled={isSubmitting}
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-accent-500 to-accent-700 px-4 py-3 text-sm font-semibold text-white shadow-[0_12px_28px_-14px_rgb(10_82_186/0.9)] transition hover:brightness-110 disabled:opacity-60"
            >
              <LogIn className="size-4" aria-hidden />
              {isSubmitting ? 'Signing in…' : 'Sign in'}
            </button>
          </form>

          <p className="mt-7 flex items-center gap-3 text-[11px] uppercase tracking-wider text-slate-400">
            <span className="h-px flex-1 bg-slate-200" aria-hidden />
            Authorised personnel only
            <span className="h-px flex-1 bg-slate-200" aria-hidden />
          </p>

          {/* No public self-registration (PRD 12.2). Accounts are created by an
              administrator, and the screen has to say so or the only way in
              looks broken. */}
          <p className="mt-4 text-center text-xs text-slate-500">
            Accounts are created by an administrator. Contact them for access or a password reset.
          </p>
        </div>

        <footer className="mx-auto mt-8 flex items-center gap-3 text-xs text-slate-400">
          <Logo className="h-6" wordmark={<span className="font-semibold">ASHOK LEYLAND</span>} />
          <span className="h-4 w-px bg-slate-200" aria-hidden />
          <span>Canteen Punching Management System</span>
        </footer>
      </main>
    </div>
  )
}
