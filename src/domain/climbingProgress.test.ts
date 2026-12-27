import { describe, expect, it } from 'vitest'
import { climbingProgress } from './climbingProgress'

const row = (date: string, grade: string, count: number, attempts: number, repeatCount: number | null = 0, repeatAttempts: number | null = 0) =>
  ({ date, grade, count, attempts, repeatCount, repeatAttempts })

describe('climbingProgress', () => {
  it('counts new problems only, hardest grade first, next to the period before', () => {
    const { grades, mixed } = climbingProgress([
      row('2026-12-01', 'V4', 5, 9, 3, 3), row('2026-12-08', 'V5', 1, 6), row('2026-08-20', 'V4', 4, 8), row('2026-01-01', 'V4', 9, 9),
    ], '2026-12-27')
    expect(grades).toEqual([
      { grade: 5, sends: 1, attempts: 6, rate: 1 / 6, previousSends: 0 },
      { grade: 4, sends: 2, attempts: 6, rate: 2 / 6, previousSends: 4 },
    ])
    expect(mixed).toBe(false)
  })
  it('uses totals for rows logged before the new/repeat split, and says so', () => {
    const { grades, mixed } = climbingProgress([row('2026-12-01', 'V3', 2, 4, null, null)], '2026-12-27')
    expect(grades[0]).toMatchObject({ sends: 2, attempts: 4 })
    expect(mixed).toBe(true)
  })
  it('ignores ungraded and future rows', () => {
    expect(climbingProgress([row('2026-12-01', '6b', 2, 4), row('2027-01-05', 'V3', 1, 1)], '2026-12-27').grades).toEqual([])
  })
})
