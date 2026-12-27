import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { renderHook, waitFor } from '@testing-library/react'
import { createElement, type ReactNode } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { savedCatalog, useExerciseCatalog } from './exerciseCatalog'

const { range, useGameData } = vi.hoisted(() => ({ range: vi.fn(), useGameData: vi.fn() }))
const calls: unknown[][] = []
vi.mock('./game', () => ({ useGameData }))
vi.mock('./supabase', () => ({
  getSupabase: () => ({
    from: () => {
      const b = { select: (...a: unknown[]) => { calls.push(['select', ...a]); return b }, or: (...a: unknown[]) => { calls.push(['or', ...a]); return b }, order: () => b, range }
      return b
    },
  }),
}))
const wrapper = ({ children }: { children: ReactNode }) => createElement(QueryClientProvider, { client: new QueryClient({ defaultOptions: { queries: { retry: false } } }) }, children)
const row = (id: string, name: string, user_id: string | null = null) => ({ id, name, user_id, canonical_id: null, is_active: true, exercise_type: null, primary_muscles: null, equipment: null, popularity: null })

beforeEach(() => { localStorage.clear(); calls.length = 0; range.mockReset(); useGameData.mockReset().mockReturnValue({ data: undefined }) })

describe('useExerciseCatalog', () => {
  it('reads shared and own rows, past the 1000-row cap', async () => {
    range.mockImplementation((from: number) => Promise.resolve({ data: from === 0 ? Array.from({ length: 1000 }, (_, i) => row(`a${i}`, `Move ${i}`)) : [row('last', 'Last One', 'u1')], error: null, count: 1001 }))
    const { result } = renderHook(() => useExerciseCatalog('u1'), { wrapper })
    await waitFor(() => expect(result.current.items).toHaveLength(1001))
    expect(result.current.items.find(i => i.id === 'last')?.own).toBe(true)
    expect(calls).toContainEqual(['or', 'user_id.is.null,user_id.eq.u1'])
  })
  it('ranks by the training log', async () => {
    range.mockResolvedValue({ data: [row('1', 'Squat'), row('2', 'Zottman Curl')], error: null, count: 2 })
    useGameData.mockReturnValue({ data: { sessions: [{ id: 's', date: '2026-01-01' }], sets: [{ sessionId: 's', exerciseName: 'Zottman Curl', weight: 20, reps: 8, durationSeconds: null }] } })
    const { result } = renderHook(() => useExerciseCatalog('u1'), { wrapper })
    await waitFor(() => expect(result.current.items[0]?.name).toBe('Zottman Curl'))
  })
  it('keeps working from the saved copy with no signal, for the same user only', async () => {
    range.mockResolvedValueOnce({ data: [row('1', 'Squat')], error: null, count: 1 })
    const first = renderHook(() => useExerciseCatalog('u1'), { wrapper })
    await waitFor(() => expect(first.result.current.items).toHaveLength(1))
    range.mockResolvedValue({ data: null, error: new Error('offline') })
    const second = renderHook(() => useExerciseCatalog('u1'), { wrapper })
    expect(second.result.current.items).toHaveLength(1)
    await waitFor(() => expect(range).toHaveBeenCalledTimes(2))
    expect(second.result.current.isError).toBe(false)
    const other = renderHook(() => useExerciseCatalog('u2'), { wrapper })
    await waitFor(() => expect(other.result.current.isError).toBe(true))
    expect(other.result.current.items).toEqual([])
  })
  it('ignores a saved copy it cannot read', () => {
    for (const bad of ['{', 'null', '{"userId":"u1","rows":[{"id":1}]}', '{"userId":"u1","rows":[]}']) {
      localStorage.setItem('tt-exercise-catalog', bad)
      expect(savedCatalog('u1')).toBeUndefined()
    }
  })
})
