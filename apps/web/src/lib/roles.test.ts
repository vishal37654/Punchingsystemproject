import { describe, expect, it } from 'vitest'

import { roleFromKey, roleKey, roleLabel } from './roles'

describe('roles', () => {
  it('uses the workbook Category verbatim', () => {
    expect(roleLabel({ source_sheet: 'CONTRACT', category: 'CANTEEN' })).toBe('CANTEEN')
  })

  it('names the EXECUTIVE sheet rather than inventing three roles', () => {
    expect(roleLabel({ source_sheet: 'EXECUTIVE', category: null })).toBe(
      'Executives, Associates & Apprentices',
    )
  })

  it('round-trips through a key, null category included', () => {
    for (const role of [
      { source_sheet: 'CONTRACT', category: 'Third Party Contract Labour' },
      { source_sheet: 'EXECUTIVE', category: null },
    ] as const) {
      expect(roleFromKey(roleKey(role))).toEqual(role)
    }
  })
})
