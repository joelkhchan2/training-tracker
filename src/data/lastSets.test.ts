import { expect, it, vi } from 'vitest'
import { fetchLastSetsByExercise } from './exerciseHistory'

const row = (session: string, date: string, type: string, weight: number | null, reps: number) => ({ exercise_id: 'p', session_id: session, set_number: 1, weight, reps, duration_seconds: null, is_warmup: false, sessions: { date, session_type: type } })
const ROWS = [row('a', '2031-01-01', 'Gym A', 35, 5), row('b', '2031-01-03', 'Ad-hoc', null, 14)]
vi.mock('./supabase', () => {
  const q: Record<string, unknown> = {}
  for (const k of ['from', 'select', 'in', 'eq']) q[k] = () => q
  q.order = () => Promise.resolve({ data: ROWS, error: null })
  return { getSupabase: () => q }
})

it('fills in the last session of the same program day, else the latest one', async () => {
  expect((await fetchLastSetsByExercise(['p'], 'u', 'Gym A')).p).toEqual([{ weight: 35, reps: 5, durationSeconds: null }])
  expect((await fetchLastSetsByExercise(['p'], 'u', 'Gym B')).p[0].reps).toBe(14)
  expect((await fetchLastSetsByExercise(['p'], 'u')).p[0].reps).toBe(14)
})
