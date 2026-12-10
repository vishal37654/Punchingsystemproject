import { zodResolver } from '@hookform/resolvers/zod'
import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { Navigate, useLocation } from 'react-router-dom'
import { z } from 'zod'

import { Logo } from '@/components/Logo'
import { useAuth } from './AuthProvider'

const schema = z.object({
  email: z.string().min(1, 'Email is required').email('Enter a valid email address'),
  password: z.string().min(1, 'Password is required'),
})

type FormValues = z.infer<typeof schema>

export function LoginPage() {
  const { session, signIn } = useAuth()
  const location = useLocation()
  const [formError, setFormError] = useState<string | null>(null)

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<FormValues>({ resolver: zodResolver(schema), defaultValues: { email: '', password: '' } })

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
    <div className="grid min-h-dvh place-items-center bg-shell p-6">
      <div className="card w-full max-w-sm p-6">
        {/* The plate is an explicit white: the artwork was drawn for a light
            background and is never inverted or recoloured for dark mode. */}
        <Logo
          className="mb-4 h-10 rounded-lg bg-[#ffffff] p-1.5 shadow-sm ring-1 ring-black/5"
          wordmark={
            <p className="mb-4 text-base font-extrabold tracking-tight text-accent-600">
              CanteenIQ
            </p>
          }
        />
        <h1 className="text-xl font-semibold text-slate-900">CanteenIQ</h1>
        <p className="mt-1 text-sm text-slate-600">
          Canteen punch analytics. Sign in to continue.
        </p>

        <form className="mt-6 space-y-4" onSubmit={handleSubmit(onSubmit)} noValidate>
          <div>
            <label htmlFor="email" className="block text-sm font-medium text-slate-700">
              Email
            </label>
            <input
              id="email"
              type="email"
              autoComplete="username"
              aria-invalid={Boolean(errors.email)}
              {...register('email')}
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
            />
            {errors.email && <p className="mt-1 text-xs text-red-700">{errors.email.message}</p>}
          </div>

          <div>
            <label htmlFor="password" className="block text-sm font-medium text-slate-700">
              Password
            </label>
            <input
              id="password"
              type="password"
              autoComplete="current-password"
              aria-invalid={Boolean(errors.password)}
              {...register('password')}
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
            />
            {errors.password && <p className="mt-1 text-xs text-red-700">{errors.password.message}</p>}
          </div>

          {formError && (
            <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-800">
              {formError}
            </p>
          )}

          <button
            type="submit"
            disabled={isSubmitting}
            className="w-full rounded-md bg-brand-600 px-4 py-2 text-sm font-medium text-white disabled:opacity-60"
          >
            {isSubmitting ? 'Signing in…' : 'Sign in'}
          </button>
        </form>

        {/* No public self-registration (PRD 12.2). Accounts are created by an admin. */}
        <p className="mt-4 text-xs text-slate-500">
          Accounts are created by an administrator. Contact them for access or a password reset.
        </p>
      </div>
    </div>
  )
}
