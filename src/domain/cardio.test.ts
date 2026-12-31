import { describe, expect, it } from 'vitest'
import { cardioSeconds, formatCardioTime, formatDistance, formatPace, fromShownDistance, toShownDistance } from './cardio'

describe('formatPace', () => {
  it('says how fast the way each sport does', () => {
    expect(formatPace('Run', 1920, 5.2)).toBe('6:09 /km')
    expect(formatPace('Run', 27 * 60 + 52, 5)).toBe('5:34 /km')
    expect(formatPace('Walk', 240, 5)).toBe('0:48 /km') // zero-pads the seconds
    expect(formatPace('Swim', 26 * 60 + 15, 1.5)).toBe('1:45 /100 m')
    expect(formatPace('Row', 8 * 60 + 20, 2)).toBe('2:05 /500 m')
    expect(formatPace('Bike', 90 * 60, 42.6)).toBe('28.4 km/h')
  })

  it('goes by the kind of sport, not the exact name', () => {
    expect(['Open water swimming', 'Rowing machine', 'BikeErg', 'Kayak', ''].map(a => formatPace(a, 600, 2))).toEqual(['0:30 /100 m', '2:30 /500 m', '12.0 km/h', '5:00 /km', '5:00 /km'])
  })

  it('is null without a time or a distance', () => {
    for (const a of ['Run', 'Swim', 'Bike']) {
      for (const km of [0, null, undefined]) expect(formatPace(a, 1800, km)).toBeNull()
      for (const s of [0, null, undefined]) expect(formatPace(a, s, 5)).toBeNull()
    }
  })
})

describe('distances', () => {
  it('shows metres for swims and rows, kilometres for the rest', () => {
    expect(['Swim', 'Row', 'Bike', 'Run'].map(a => formatDistance(a, 1.525))).toEqual(['1,525 m', '1,525 m', '1.52 km', '1.52 km'])
    expect(formatDistance('Swim', null)).toBeNull()
  })
  it('comes back as typed after being stored in kilometres', () => {
    for (const m of [25, 475, 1525, 1900, 21097, 42195]) expect(toShownDistance('Row', fromShownDistance('Row', m))).toBe(m)
    expect(fromShownDistance('Swim', 1500)).toBe(1.5)
    expect(toShownDistance('Bike', fromShownDistance('Bike', 42.6))).toBe(42.6)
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
