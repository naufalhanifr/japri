import { describe, expect, it } from 'vitest'
import { initials } from './format'

describe('initials', () => {
  it('takes two letters of a name', () => {
    expect(initials('Budi Santoso')).toBe('BS')
    expect(initials('budi')).toBe('BU')
    expect(initials('  ')).toBe('?')
  })
  it('does not split an emoji', () => {
    expect(initials('😀 Budi')).toBe('😀B')
    expect(initials('😀😀x')).toBe('😀😀')
  })
})
