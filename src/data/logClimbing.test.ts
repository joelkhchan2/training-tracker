import { describe, expect, it, vi, beforeEach } from 'vitest'
import { renderHook } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createElement, type ReactNode } from 'react'
import { useLogClimbing } from './logClimbing'

const { rpc, upsert, getUser } = vi.hoisted(() => ({ rpc: vi.fn(), upsert: vi.fn(), getUser: vi.fn() }))
vi.mock('./supabase', () => ({
  getSupabase: () => ({ rpc, auth: { getUser }, from: () => ({ upsert }) }),
}))

function wrapper({ children }: { children: ReactNode }) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  return createElement(QueryClientProvider, { client: qc }, children)
}

describe('useLogClimbing', () => {
  beforeEach(() => {
    rpc.mockReset(); upsert.mockReset(); getUser.mockReset()
    upsert.mockResolvedValue({ error: null })
    getUser.mockResolvedValue({ data: { user: { id: 'user-1' } }, error: null })
  })

  it('maps the RPC jsonb result to camelCase and sends the repeat split as snake_case keys', async () => {
    rpc.mockResolvedValue({ data: { session_id: 'sess-1', new_max_grade: 6, previous_max_grade: 5 }, error: null })
    const { result } = renderHook(() => useLogClimbing(), { wrapper })
    const res = await result.current.mutateAsync({
      clientId: 'c1', date: '2026-07-23', notes: null, sends: [{ grade: 'V6', count: 3, attempts: 5, repeatCount: 2, repeatAttempts: 2 }],
    })
    expect(res).toEqual({ sessionId: 'sess-1', newMaxGrade: 6, previousMaxGrade: 5 })
    expect(rpc).toHaveBeenCalledWith('log_climbing', {
      p_client_id: 'c1', p_date: '2026-07-23', p_notes: null, p_sends: [{ grade: 'V6', count: 3, attempts: 5, repeat_count: 2, repeat_attempts: 2 }],
    })
  })

  it('throws when the RPC returns an error', async () => {
    rpc.mockResolvedValue({ data: null, error: new Error('boom') })
    const { result } = renderHook(() => useLogClimbing(), { wrapper })
    await expect(result.current.mutateAsync({
      clientId: 'c1', date: '2026-07-23', notes: null, sends: [{ grade: 'V6', count: 1, attempts: 1, repeatCount: 0, repeatAttempts: 0 }],
    })).rejects.toThrow('boom')
  })

  it('passes cursor advance params when nextCursor is provided and does not otherwise', async () => {
    rpc.mockResolvedValue({ data: { session_id: 's', new_max_grade: null, previous_max_grade: null }, error: null })
    const { result } = renderHook(() => useLogClimbing(), { wrapper })

    await result.current.mutateAsync({
      clientId: 'c1', date: '2026-07-30', notes: null, sends: [{ grade: 'V4', count: 1, attempts: 1, repeatCount: 0, repeatAttempts: 0 }],
      nextCursor: { dayIndex: 1, week: 1, cycle: 1 }, lastAdvanceKey: '1-1-1',
    })
    expect(rpc).toHaveBeenLastCalledWith('log_climbing', {
      p_client_id: 'c1', p_date: '2026-07-30', p_notes: null,
      p_sends: [{ grade: 'V4', count: 1, attempts: 1, repeat_count: 0, repeat_attempts: 0 }],
      p_next_cursor: { dayIndex: 1, week: 1, cycle: 1 }, p_last_advance_key: '1-1-1',
    })

    await result.current.mutateAsync({
      clientId: 'c2', date: '2026-07-30', notes: null, sends: [{ grade: 'V4', count: 1, attempts: 1, repeatCount: 0, repeatAttempts: 0 }],
    })
    expect(rpc).toHaveBeenLastCalledWith('log_climbing', {
      p_client_id: 'c2', p_date: '2026-07-30', p_notes: null,
      p_sends: [{ grade: 'V4', count: 1, attempts: 1, repeat_count: 0, repeat_attempts: 0 }],
    })
  })

  it('writes the due training-max bumps after the RPC succeeds, only for a program-linked advance', async () => {
    rpc.mockResolvedValue({ data: { session_id: 's', new_max_grade: null, previous_max_grade: null }, error: null })
    const { result } = renderHook(() => useLogClimbing(), { wrapper })
    const sends = [{ grade: 'V4', count: 1, attempts: 1, repeatCount: 0, repeatAttempts: 0 }]
    const bump = [{ key: 'squat', value: 310, prev_value: 300 }]

    await result.current.mutateAsync({
      clientId: 'c1', date: '2026-07-30', notes: null, sends,
      nextCursor: { dayIndex: 0, week: 1, cycle: 2 }, lastAdvanceKey: '2-1-0', trainingMaxUpdates: bump,
    })
    expect(upsert).toHaveBeenCalledWith(
      [{ user_id: 'user-1', key: 'squat', value: 310, prev_value: 300 }],
      { onConflict: 'user_id,key' },
    )
    // The RPC params are untouched by the bump (no migration needed).
    expect(rpc.mock.calls[0][1]).not.toHaveProperty('p_training_maxes')

    upsert.mockClear()
    await result.current.mutateAsync({ clientId: 'c2', date: '2026-07-30', notes: null, sends, trainingMaxUpdates: bump })
    expect(upsert).not.toHaveBeenCalled()
  })

  it('does not write bumps when the RPC fails', async () => {
    rpc.mockResolvedValue({ data: null, error: new Error('boom') })
    const { result } = renderHook(() => useLogClimbing(), { wrapper })
    await expect(result.current.mutateAsync({
      clientId: 'c1', date: '2026-07-30', notes: null, sends: [{ grade: 'V4', count: 1, attempts: 1, repeatCount: 0, repeatAttempts: 0 }],
      nextCursor: { dayIndex: 0, week: 1, cycle: 2 }, lastAdvanceKey: '2-1-0',
      trainingMaxUpdates: [{ key: 'squat', value: 310, prev_value: 300 }],
    })).rejects.toThrow('boom')
    expect(upsert).not.toHaveBeenCalled()
  })
})
