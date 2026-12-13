import { afterEach, describe, expect, it, vi } from 'vitest'
import { escapeHandled, markEscapeHandled } from './escapeGuard'

describe('escapeGuard', () => {
  afterEach(() => vi.useRealTimers())

  it('is handled right after a dropdown closed on Escape, and expires', () => {
    vi.useFakeTimers()
    expect(escapeHandled()).toBe(false)
    markEscapeHandled()
    expect(escapeHandled()).toBe(true)
    vi.advanceTimersByTime(300)
    expect(escapeHandled()).toBe(false)
  })
})
