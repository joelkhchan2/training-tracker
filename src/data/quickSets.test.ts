import { describe, expect, it } from 'vitest'
import { lastSetOf } from './quickSets'

describe('lastSetOf', () => {
  const session = (id: string, at: string) => ({ id, at, date: at.slice(0, 10), discipline: 'strength', sessionType: null, bodyWeight: null, durationMinutes: null })
  const set = (sessionId: string, exerciseName: string, weight: number, isWarmup = false) => ({ sessionId, exerciseName, weight, reps: 5, durationSeconds: null, isWarmup })
  const data = {
    sessions: [session('new', '2030-01-02T10:00:00.000Z'), session('old', '2030-01-01T10:00:00.000Z')],
    sets: [set('new', 'Push-up', 10), set('new', 'push ups', 15), set('new', 'Push-ups', 5, true), set('old', 'Push-ups', 99)],
  }
  it('is the last working set of the latest session, under any spelling', () => {
    expect(lastSetOf(data, 'Push-ups')).toEqual({ weight: 15, reps: 5, durationSeconds: null })
    expect(lastSetOf(data, 'Squat')).toBeNull()
    expect(lastSetOf(undefined, 'Squat')).toBeNull()
  })
})
