import { renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { DARK_VIZ, LIGHT_VIZ, useChartMotion, vizFor } from './viz'

function mockMedia(matches: boolean) {
  vi.stubGlobal('matchMedia', () =>
    ({ matches, addEventListener: vi.fn(), removeEventListener: vi.fn() }) as unknown,
  )
}

afterEach(() => vi.unstubAllGlobals())

describe('viz', () => {
  it('serves a different series per theme, never an inversion', () => {
    expect(vizFor('light').series[0]).toBe(LIGHT_VIZ.series[0])
    expect(vizFor('dark').series[0]).toBe(DARK_VIZ.series[0])
    expect(DARK_VIZ.series).not.toEqual(LIGHT_VIZ.series)
  })

  it('animates by default', () => {
    mockMedia(false)
    const { result } = renderHook(() => useChartMotion(200))
    expect(result.current.isAnimationActive).toBe(true)
    expect(result.current.animationDuration).toBeGreaterThan(0)
    expect(result.current.animationBegin).toBe(200)
  })

  it('stops entirely under prefers-reduced-motion', () => {
    mockMedia(true)
    const { result } = renderHook(() => useChartMotion(200))
    expect(result.current.isAnimationActive).toBe(false)
    expect(result.current.animationDuration).toBe(0)
    expect(result.current.animationBegin).toBe(0)
  })
})
