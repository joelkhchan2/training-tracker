import { createElement } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, renderHook } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { emptyGameState } from '../domain/game'
import { isMissingTable, sessionEventTime, todayLocal } from './game'

describe('game data helpers', () => {
  it('uses the start time only when it falls on the logged date', () => {
    expect(sessionEventTime('2026-12-21', '2026-12-21T12:27:10.530Z')).toBe('2026-12-21T12:27:10.530Z')
    // An evening session in UTC-10 starts the next UTC day: still its own real time.
    expect(sessionEventTime('2026-11-04', '2026-11-05T05:00:00.000Z')).toBe('2026-11-05T05:00:00.000Z')
    // A morning session in UTC+12 starts the previous UTC day.
    expect(sessionEventTime('2026-11-04', '2026-11-03T20:00:00.000Z')).toBe('2026-11-03T20:00:00.000Z')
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

describe('fetchAll', () => {
  it('reads the first page with a count, then the rest in parallel', async () => {
    const { fetchAll } = await import('./game')
    const calls: [number, number][] = []
    const rows = Array.from({ length: 2500 }, (_, i) => i)
    const out = await fetchAll<number>(async (f, t) => { calls.push([f, t]); return { data: rows.slice(f, t + 1), error: null, count: rows.length } })
    expect(out).toEqual(rows)
    expect(calls).toEqual([[0, 999], [1000, 1999], [2000, 2999]])
  })
  it('returns a single short page without further requests', async () => {
    const { fetchAll } = await import('./game')
    let n = 0
    const out = await fetchAll<number>(async () => { n++; return { data: [1, 2], error: null, count: 2 } })
    expect(out).toEqual([1, 2])
    expect(n).toBe(1)
  })
})

describe('useGame', () => {
  it('gives the next energy when it is due, with no reload and no other change', async () => {
    vi.useFakeTimers({ now: new Date('2027-02-01T00:30:00.000Z') })
    const { useGame } = await import('./game')
    const claims = [{ at: '2027-02-01T00:00:00.000Z', date: '2027-01-31', fights: 8, fromFight: 0, wins: 8, losses: 0, gp: 0, stageBefore: 1, stageAfter: 1, progressAfter: 0, bosses: [] }]
    const state = { ...emptyGameState(), gameStart: '2026-12-26', arena: { stage: 1, progress: 0, fights: 8, maxStage: 1, claims } }
    const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity, retry: false } } })
    client.setQueryData(['game', 'u'], { userId: 'u', sessions: [], sets: [], climbs: [], cardio: [], seededPrs: [], checkins: [], questCompletions: [], events: [], eventsCursor: null, gameTablesMissing: false, state })
    const { result, unmount } = renderHook(() => useGame('u'), { wrapper: ({ children }) => createElement(QueryClientProvider, { client }, children) })
    const energy = () => result.current.snapshot?.arena.energy
    expect([energy(), result.current.snapshot?.arena.nextEnergyAt]).toEqual([0, '2027-02-01T12:00:00.000Z'])
    act(() => { vi.advanceTimersByTime(11 * 3_600_000) })
    expect(energy()).toBe(0)
    act(() => { vi.advanceTimersByTime(3_600_000) })
    expect(energy()).toBe(1)
    act(() => { vi.advanceTimersByTime(12 * 3_600_000) })
    expect(energy()).toBe(2)
    unmount()
    vi.useRealTimers()
  })
})
