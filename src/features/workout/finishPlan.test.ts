import { describe, expect, it } from 'vitest'
import { planFinish } from './finishPlan'
import type { SessionExercise } from './sessionStore'

const ex = (sets: { reps: number | null; done: boolean }[]): SessionExercise => ({
  id: 'a', exerciseId: null, exerciseName: 'Squat', kind: 'strength', inputType: 'weighted',
  sets: sets.map(s => ({ weight: 100, durationSeconds: null, ...s })),
})
const NOW = new Date(2026, 11, 25, 9, 0)
const at = (h: number) => new Date(NOW.getTime() - h * 3_600_000).toISOString()

describe('planFinish', () => {
  it('saves a normal session without asking', () => {
    expect(planFinish([ex([{ reps: 5, done: true }])], at(1), null, NOW)).toMatchObject({ ask: false, date: '2026-12-25', durationMinutes: 60 })
  })
  it('does not ask when nothing at all is ticked (people who never tick)', () => {
    expect(planFinish([ex([{ reps: 5, done: false }, { reps: 5, done: false }])], at(1), null, NOW).ask).toBe(false)
  })
  it('ignores empty sets and asks when ticks are partial', () => {
    expect(planFinish([ex([{ reps: 5, done: true }, { reps: 5, done: false }, { reps: 0, done: false }])], at(1), null, NOW)).toMatchObject({ filled: 2, done: 1, ask: true })
  })
  it('ends a session left open at its last logged set', () => {
    expect(planFinish([ex([{ reps: 5, done: true }])], at(42), at(41), NOW)).toMatchObject({ stale: true, ask: true, date: '2026-12-23', durationMinutes: 60 })
  })
  it('claims no duration when the last edit was also long after the start', () => {
    expect(planFinish([ex([{ reps: 5, done: true }])], at(42), at(0), NOW)).toMatchObject({ durationMinutes: null, endTime: null })
  })
  it('keeps a session that crosses midnight on its starting day', () => {
    const now = new Date(2026, 11, 25, 0, 30)
    expect(planFinish([ex([{ reps: 5, done: true }])], new Date(2026, 11, 24, 23, 0).toISOString(), null, now)).toMatchObject({ date: '2026-12-24', durationMinutes: 90, stale: true })
  })
})
