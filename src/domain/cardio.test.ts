import { describe, expect, it } from 'vitest'
import { cardioSeconds, formatCardioTime, formatPace } from './cardio'

describe('formatPace', () => {
  it('formats a time and a distance as m:ss per km, rounded to whole seconds', () => {
    expect(formatPace(1920, 5.2)).toBe('6:09')
    expect(formatPace(240, 5)).toBe('0:48') // zero-pads the seconds
    expect(formatPace(600, 5)).toBe('2:00')
    expect(formatPace(27 * 60 + 52, 5)).toBe('5:34')
  })

  it('is null without a time or a distance', () => {
    for (const km of [0, null, undefined]) expect(formatPace(1800, km)).toBeNull()
    for (const s of [0, null, undefined]) expect(formatPace(s, 5)).toBeNull()
  })
})

describe('cardio time', () => {
  it('uses the exact seconds when there are any, else the whole minutes', () => {
    expect(cardioSeconds({ durationMinutes: 28, durationSeconds: 1672 })).toBe(1672)
    expect(cardioSeconds({ durationMinutes: 28 })).toBe(1680)
    expect(cardioSeconds({ durationMinutes: null, durationSeconds: null })).toBeNull()
  })

  it('shows an exact time as a clock and a whole-minute row as minutes', () => {
    expect(formatCardioTime({ durationMinutes: 28, durationSeconds: 1672 })).toBe('27:52')
    expect(formatCardioTime({ durationMinutes: 66, durationSeconds: 3930 })).toBe('1:05:30')
    expect(formatCardioTime({ durationMinutes: 28, durationSeconds: null })).toBe('28 min')
    expect(formatCardioTime({ durationMinutes: null })).toBeNull()
  })
})
