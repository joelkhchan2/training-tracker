import { describe, expect, it, vi } from 'vitest'
import { buildTraining } from './training'

vi.mock('./supabase', () => ({ getSupabase: () => ({}) }))

type Input = Parameters<typeof buildTraining>[0]
const session = (id: string, date: string, discipline = 'climbing') => ({ id, date, at: `${date}T10:00:00.000Z`, discipline, sessionType: null, bodyWeight: null, durationMinutes: null })
const climb = (sessionId: string, grade: string, count: number) => ({ sessionId, grade, count, attempts: count + 1, repeatCount: null, repeatAttempts: null })
const input = (x: Partial<Input>): Input => ({ sessions: [], sets: [], climbs: [], cardio: [], checkins: [], seededPrs: [], ...x })

describe('buildTraining', () => {
  it('marks the session of each new hardest grade, except the first one logged', () => {
    const t = buildTraining(input({ sessions: [session('a', '2026-01-01'), session('b', '2026-02-01'), session('c', '2026-03-01')], climbs: [climb('c', 'V4', 1), climb('a', 'V3', 2), climb('b', 'V3', 1), climb('c', 'V5', 1)] }), '2026-12-28')
    expect([...t.gradeRecords]).toEqual([['c', 5]])
  })

  it('respects a grade record kept before the log', () => {
    const seededPrs = [{ exerciseName: 'Climbing', kind: 'max_v_grade' as const, value: 5, weight: null, reps: null, date: '2025-06-01' }]
    const t = buildTraining(input({ sessions: [session('a', '2026-01-01'), session('b', '2026-02-01')], climbs: [climb('a', 'V3', 2), climb('b', 'V5', 1)], seededPrs }), '2026-12-28')
    expect(t.gradeRecords.size).toBe(0)
    expect(t.grades[0]).toEqual({ grade: 5, firstSent: '2025-06-01', sends: 1 })
  })
})
