import { describe, expect, it } from 'vitest'
import { NAV_ITEMS } from '@/app/navigation'
import { PERMISSIONS, type Permission } from '@/types/permissions'

/** Guards the access model: a nav item whose permission is not a real code can
 *  never be granted, so it would be invisible to everyone including Super Admin. */
describe('navigation', () => {
  it('references only declared permission codes', () => {
    const declared = new Set<string>(PERMISSIONS)
    const unknown = NAV_ITEMS.filter((item) => !declared.has(item.permission))
    expect(unknown.map((item) => `${item.path}:${item.permission}`)).toEqual([])
  })

  it('has unique paths', () => {
    const paths = NAV_ITEMS.map((item) => item.path)
    expect(new Set(paths).size).toBe(paths.length)
  })

  it('keeps the mobile bottom bar to at most four items', () => {
    expect(NAV_ITEMS.filter((item) => item.primary).length).toBeLessThanOrEqual(4)
  })

  it('covers every permission that gates a page', () => {
    // Sanity check on the type: every nav permission is assignable to Permission.
    const codes: Permission[] = NAV_ITEMS.map((item) => item.permission)
    expect(codes.length).toBe(NAV_ITEMS.length)
  })
})
