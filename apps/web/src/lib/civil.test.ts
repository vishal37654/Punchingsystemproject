import { describe, expect, it } from 'vitest'

import { formatCivilRange, fromCivil, to12Hour, toCivil, toHHmm } from './civil'

describe('civil dates', () => {
  it('round-trips without shifting a day', () => {
    for (const value of ['2026-01-01', '2026-12-09', '2026-12-31', '2024-02-29']) {
      expect(toCivil(fromCivil(value)!)).toBe(value)
    }
  })

  it('builds a local date, never a UTC one', () => {
    const date = fromCivil('2026-12-09')!
    expect(date.getFullYear()).toBe(2026)
    expect(date.getMonth()).toBe(11)
    expect(date.getDate()).toBe(9)
    expect(date.getHours()).toBe(0)
  })

  it('rejects a date the Date constructor would roll forward', () => {
    expect(fromCivil('2026-02-31')).toBeUndefined()
    expect(fromCivil('2026-13-01')).toBeUndefined()
    expect(fromCivil('09-12-2026')).toBeUndefined()
    expect(fromCivil('')).toBeUndefined()
    expect(fromCivil(null)).toBeUndefined()
  })

  it('shows one day when both ends match', () => {
    expect(formatCivilRange('2026-12-09', '2026-12-09')).not.toContain('–')
  })
})

describe('clock times', () => {
  it('displays 12-hour and keeps midnight and noon straight', () => {
    expect(to12Hour('00:00')).toBe('12:00 am')
    expect(to12Hour('06:30')).toBe('6:30 am')
    expect(to12Hour('12:00')).toBe('12:00 pm')
    expect(to12Hour('13:05')).toBe('1:05 pm')
    expect(to12Hour('23:59')).toBe('11:59 pm')
  })

  it('trims a postgres time to what a time input accepts', () => {
    expect(toHHmm('14:35:00')).toBe('14:35')
    expect(toHHmm('14:35')).toBe('14:35')
    expect(toHHmm(null)).toBe('')
  })
})
