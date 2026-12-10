/**
 * The customer's logo, if one has been supplied.
 *
 * The file is not in the repository: brand artwork is licensed to its owner,
 * not to this codebase, so it is dropped into `public/brand/` at deploy time
 * and gitignored. See that folder's README.
 *
 * Three steps down: `/brand/logo.svg`, then `/brand/logo.png`, then a plain
 * wordmark. The wordmark is a real fallback, not a placeholder to be fixed
 * later - a build with no artwork still renders something sensible, which is
 * what keeps the artwork optional.
 *
 * The mark is never redrawn, recoloured or stretched here. `object-contain`
 * keeps the supplied proportions whatever box it is given.
 */

import { useState } from 'react'

import { cn } from '@/lib/utils'

const SOURCES = ['/brand/logo.svg', '/brand/logo.png']

export function Logo({
  className,
  wordmark,
  alt = 'Customer logo',
}: {
  className?: string
  /** Shown when no artwork is present. */
  wordmark: React.ReactNode
  alt?: string
}) {
  const [step, setStep] = useState(0)

  if (step >= SOURCES.length) return <>{wordmark}</>

  return (
    <img
      src={SOURCES[step]}
      alt={alt}
      onError={() => setStep((s) => s + 1)}
      className={cn('h-8 w-auto object-contain', className)}
    />
  )
}
