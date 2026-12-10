/**
 * Regression: the selected day could not be moved.
 *
 * The picker used to hold two pieces of state - a committed draft and whatever
 * DayPicker had selected - and the footer read the committed one. A click that
 * started a new range therefore changed the calendar but not the footer, and a
 * click that cleared the selection was immediately undone by the fallback, so
 * the first day looked stuck. These tests pin the single-source-of-truth
 * behaviour that replaced it.
 */

import { fireEvent, render, screen, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

import { DateRangePicker } from './DateRangePicker'

const VALUE = { from: '2026-11-11', to: '2026-11-27' }

function open() {
  fireEvent.click(screen.getByRole('button', { name: /11\/11\/2026/ }))
  return screen.getByRole('dialog')
}

/** The footer line, which is the draft made visible. */
function footer(dialog: HTMLElement) {
  return dialog.querySelector('p')?.textContent?.replace(/\s+/g, ' ').trim() ?? ''
}

function dayButton(dialog: HTMLElement, label: string) {
  return within(dialog).getByRole('button', { name: label })
}

describe('DateRangePicker', () => {
  it('opens showing the applied range', () => {
    render(<DateRangePicker value={VALUE} onChange={vi.fn()} />)
    expect(footer(open())).toBe('11/11/2026 → 27/11/2026')
  })

  it('starts a new range when a day is clicked, instead of snapping back', () => {
    render(<DateRangePicker value={VALUE} onChange={vi.fn()} />)
    const dialog = open()

    fireEvent.click(dayButton(dialog, 'Wednesday, November 4th, 2026'))

    // The footer follows the calendar. Before the fix it still read 11/11.
    expect(footer(dialog)).toBe('04/11/2026 → …')
    expect(screen.getByRole('button', { name: 'Apply' })).toBeDisabled()
  })

  it('completes the range on the second click and applies it', () => {
    const onChange = vi.fn()
    render(<DateRangePicker value={VALUE} onChange={onChange} />)
    const dialog = open()

    fireEvent.click(dayButton(dialog, 'Wednesday, November 4th, 2026'))
    fireEvent.click(dayButton(dialog, 'Friday, November 6th, 2026'))
    expect(footer(dialog)).toBe('04/11/2026 → 06/11/2026')

    fireEvent.click(screen.getByRole('button', { name: 'Apply' }))
    expect(onChange).toHaveBeenCalledWith({ from: '2026-11-04', to: '2026-11-06' })
  })

  it('does not apply anything when cancelled', () => {
    const onChange = vi.fn()
    render(<DateRangePicker value={VALUE} onChange={onChange} />)
    const dialog = open()

    fireEvent.click(dayButton(dialog, 'Wednesday, November 4th, 2026'))
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))

    expect(onChange).not.toHaveBeenCalled()
    // Reopening starts again from what is applied, not from the dropped draft.
    expect(footer(open())).toBe('11/11/2026 → 27/11/2026')
  })

  it('fills the draft from a preset without applying it', () => {
    const onChange = vi.fn()
    render(<DateRangePicker value={VALUE} onChange={onChange} />)
    const dialog = open()

    fireEvent.click(within(dialog).getByRole('button', { name: 'Last 7 Days' }))
    expect(footer(dialog)).not.toBe('11/11/2026 → 27/11/2026')
    expect(onChange).not.toHaveBeenCalled()
  })
})
