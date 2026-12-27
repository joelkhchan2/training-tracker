import { describe, expect, it } from 'vitest'
import { formatDay, isLoggableDate, localDateString } from './localDate'

describe('local dates', () => {
  it('uses the local calendar day, not the UTC one', () => {
    expect(localDateString(new Date(2026, 11, 28, 23, 30))).toBe('2026-12-28')
    expect(localDateString(new Date(2026, 0, 5, 0, 5))).toBe('2026-01-05')
  })
  it('accepts past days and today, and refuses future or malformed ones', () => {
    expect(isLoggableDate('2026-12-28', '2026-12-28')).toBe(true)
    expect(isLoggableDate('2026-12-29', '2026-12-28')).toBe(false)
    expect(isLoggableDate('', '2026-12-28')).toBe(false)
  })
  it('names the weekday, and the year only when it is another one', () => {
    expect(formatDay('2026-12-28', '2026-12-30')).toBe('Mon, Dec 28')
    expect(formatDay('2025-12-28', '2026-12-30')).toContain('2025')
    expect(formatDay('nonsense')).toBe('nonsense')
  })
})
