import { describe, expect, it } from 'vitest'
import { placePopup } from './popupPlacement'

describe('placePopup', () => {
  const field = { top: 700, bottom: 744 }

  it('opens below when the content fits', () => {
    expect(placePopup({ top: 100, bottom: 144 }, 0, 844, 280)).toEqual({ flip: false, room: 844 - 144 - 12 })
  })

  it('flips up when the room below is too small and above is larger (390x844 field near the bottom)', () => {
    const result = placePopup(field, 0, 844, 280)
    expect(result.flip).toBe(true)
    expect(result.room).toBe(700 - 12)
  })

  it('stays below when both sides are too small but below is larger', () => {
    const result = placePopup({ top: 100, bottom: 144 }, 0, 400, 500)
    expect(result.flip).toBe(false)
    expect(result.room).toBe(400 - 144 - 12)
  })

  it('counts the on-screen keyboard through the visual viewport bottom', () => {
    const result = placePopup({ top: 300, bottom: 344 }, 0, 400, 200)
    expect(result.flip).toBe(true)
    expect(result.room).toBe(300 - 12)
  })

  it('keeps the whole popup, footer included, on screen when flipped (390x504, field at y 252)', () => {
    const frame = 55
    const result = placePopup({ top: 252, bottom: 296 }, 0, 504, 280 + frame, frame)
    expect(result.flip).toBe(true)
    expect(252 - 4 - (result.room + frame)).toBeGreaterThanOrEqual(0)
  })

  it('keeps the popup under the field when it opens below', () => {
    const result = placePopup({ top: 100, bottom: 144 }, 0, 400, 500, 55)
    expect(result.flip).toBe(false)
    expect(144 + 4 + result.room + 55).toBeLessThanOrEqual(400)
  })

  it('never returns less than the minimum room', () => {
    expect(placePopup({ top: 5, bottom: 49 }, 0, 60, 280).room).toBe(72)
  })
})
