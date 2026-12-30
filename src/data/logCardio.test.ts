import { describe, expect, it, vi, beforeEach } from 'vitest'
import { renderHook } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createElement, type ReactNode } from 'react'
import { useLogCardio, useUpdateCardio } from './logCardio'

const { rpc, session } = vi.hoisted(() => ({ rpc: vi.fn(), session: vi.fn() }))
vi.mock('./supabase', () => ({ getSupabase: () => ({ rpc, from: () => ({ select: () => ({ eq: () => ({ maybeSingle: session }) }) }) }) }))

function wrapper({ children }: { children: ReactNode }) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  return createElement(QueryClientProvider, { client: qc }, children)
}

describe('useLogCardio', () => {
  beforeEach(() => rpc.mockReset())

  it('calls log_cardio with the base params and returns the session id (ad-hoc)', async () => {
    rpc.mockResolvedValue({ data: 'sess-1', error: null })
    const { result } = renderHook(() => useLogCardio(), { wrapper })
    const id = await result.current.mutateAsync({
      clientId: 'c1', date: '2026-07-30', activity: 'Run', durationMinutes: 30, durationSeconds: 1810, distanceKm: 5, notes: null,
    })
    expect(id).toBe('sess-1')
    expect(rpc).toHaveBeenCalledWith('log_cardio', {
      p_client_id: 'c1', p_date: '2026-07-30', p_activity: 'Run',
      p_duration_minutes: 30, p_duration_seconds: 1810, p_distance_km: 5, p_notes: null,
    })
  })

  it('passes cursor advance params when nextCursor is provided', async () => {
    rpc.mockResolvedValue({ data: 'sess-2', error: null })
    const { result } = renderHook(() => useLogCardio(), { wrapper })
    await result.current.mutateAsync({
      clientId: 'c2', date: '2026-07-30', activity: 'Run', durationMinutes: 30, durationSeconds: 1810, distanceKm: 5, notes: null,
      nextCursor: { dayIndex: 2, week: 1, cycle: 1 }, lastAdvanceKey: '1-1-2',
    })
    expect(rpc).toHaveBeenCalledWith('log_cardio', {
      p_client_id: 'c2', p_date: '2026-07-30', p_activity: 'Run',
      p_duration_minutes: 30, p_duration_seconds: 1810, p_distance_km: 5, p_notes: null,
      p_next_cursor: { dayIndex: 2, week: 1, cycle: 1 }, p_last_advance_key: '1-1-2',
    })
  })

  it('throws when the RPC returns an error', async () => {
    rpc.mockResolvedValue({ data: null, error: new Error('boom') })
    const { result } = renderHook(() => useLogCardio(), { wrapper })
    await expect(result.current.mutateAsync({
      clientId: 'c3', date: '2026-07-30', activity: 'Run', durationMinutes: 30, durationSeconds: 1810, distanceKm: 5, notes: null,
    })).rejects.toThrow('boom')
  })
})

describe('useUpdateCardio', () => {
  const next = { sessionId: 's1', date: '2026-12-30', activity: 'Run', durationMinutes: null, durationSeconds: 1672, distanceKm: 5, notes: null }
  beforeEach(() => { rpc.mockReset(); session.mockReset() })

  it("replaces the session under its own client id and never moves the program", async () => {
    session.mockResolvedValue({ data: { client_id: 'c9' }, error: null })
    rpc.mockResolvedValue({ data: 's1', error: null })
    const { result } = renderHook(() => useUpdateCardio(), { wrapper })
    await result.current.mutateAsync(next)
    expect(rpc).toHaveBeenCalledExactlyOnceWith('log_cardio', {
      p_client_id: 'c9', p_date: '2026-12-30', p_activity: 'Run',
      p_duration_minutes: null, p_duration_seconds: 1672, p_distance_km: 5, p_notes: null,
    })
  })

  it('saves nothing when the session is gone', async () => {
    session.mockResolvedValue({ data: null, error: null })
    const { result } = renderHook(() => useUpdateCardio(), { wrapper })
    await expect(result.current.mutateAsync(next)).rejects.toThrow('Session not found')
    expect(rpc).not.toHaveBeenCalled()
  })
})
