import { describe, expect, it } from 'vitest'
import { isMissingTable, sessionEventTime, todayLocal } from './game'

describe('game data helpers', () => {
  it('uses the start time only when it falls on the logged date', () => {
    expect(sessionEventTime('2026-12-21', '2026-12-21T12:27:10.530Z')).toBe('2026-12-21T12:27:10.530Z')
    expect(sessionEventTime('2026-05-04', '2026-07-17T13:46:50.892Z')).toBe('2026-05-04T12:00:00.000Z')
    expect(sessionEventTime('2026-05-04', null)).toBe('2026-05-04T12:00:00.000Z')
  })
  it('formats the local date', () => {
    expect(todayLocal(new Date(2026, 0, 5, 23, 59))).toBe('2026-01-05')
  })
  it('recognises a missing-table error from Postgres or PostgREST', () => {
    expect(isMissingTable({ code: '42P01' })).toBe(true)
    expect(isMissingTable({ code: 'PGRST205' })).toBe(true)
    expect(isMissingTable({ code: '23505' })).toBe(false)
    expect(isMissingTable(null)).toBe(false)
  })
})
