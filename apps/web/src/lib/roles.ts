/**
 * What a "role" is, in one place.
 *
 * CONTRACT LIST carries a Category column and that column IS the role - the
 * words are typed by whoever maintains the workbook and are copied through
 * verbatim, never interpreted.
 *
 * EXECUTIVES ASSOCIATES APPRENTIC has no such column. Its three job titles are
 * in the worksheet name and nowhere in the data, so that sheet is one role,
 * named for what it is rather than split into three by guessing. The day the
 * source gains a column for it, this is the only function that changes.
 */

export type RoleKeyParts = {
  source_sheet: 'CONTRACT' | 'EXECUTIVE'
  category: string | null
}

export function roleLabel(role: RoleKeyParts) {
  if (role.category) return role.category
  return role.source_sheet === 'EXECUTIVE'
    ? 'Executives, Associates & Apprentices'
    : 'No category recorded'
}

/** A stable value for a <select> or a React key. The separator is a pipe
 *  because no category in the data contains one; roleFromKey is the only
 *  reader, so the two stay a matched pair. */
export function roleKey(role: RoleKeyParts) {
  return `${role.source_sheet}|${role.category ?? ''}`
}

export function roleFromKey(key: string): RoleKeyParts {
  const [sheet, ...rest] = key.split('|')
  const category = rest.join('|')
  return {
    source_sheet: sheet as RoleKeyParts['source_sheet'],
    category: category === '' ? null : category,
  }
}
