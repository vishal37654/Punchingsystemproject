import { afterEach, describe, expect, it, vi } from 'vitest'

import { applyTheme, currentTheme, setTheme } from './theme'

function mockSystem(dark: boolean) {
  vi.stubGlobal('matchMedia', () =>
    ({ matches: dark, addEventListener: vi.fn(), removeEventListener: vi.fn() }) as unknown,
  )
}

afterEach(() => {
  localStorage.clear()
  vi.unstubAllGlobals()
  document.documentElement.classList.remove('dark')
})

describe('theme', () => {
  it('follows the system until a choice is made', () => {
    mockSystem(true)
    expect(currentTheme()).toBe('dark')
    mockSystem(false)
    expect(currentTheme()).toBe('light')
  })

  it('lets an explicit choice override the system', () => {
    mockSystem(true)
    setTheme('light')
    expect(currentTheme()).toBe('light')
    expect(document.documentElement.classList.contains('dark')).toBe(false)
  })

  it('ignores a stored value that is not a theme', () => {
    mockSystem(false)
    localStorage.setItem('canteen.theme', 'solarized')
    expect(currentTheme()).toBe('light')
  })

  it('still applies the theme when storage refuses', () => {
    mockSystem(false)
    const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('denied')
    })
    expect(() => setTheme('dark')).not.toThrow()
    expect(document.documentElement.classList.contains('dark')).toBe(true)
    setItem.mockRestore()
  })

  it('sets color-scheme so native controls follow', () => {
    applyTheme('dark')
    expect(document.documentElement.style.colorScheme).toBe('dark')
  })
})
