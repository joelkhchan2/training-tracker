import { describe, expect, it } from 'vitest'
import { computeGame } from './engine'
import { emptyGameState, type GameInput, type GameSet } from './types'

/** Ten years of training at a heavy cadence (2 gym + 2 climbing days a week, all daily quests). */
function tenYears(): GameInput {
  const sessions: GameInput['sessions'] = [], sets: GameSet[] = [], climbs: GameInput['climbs'] = [], questCompletions: GameInput['questCompletions'] = []
  const start = Date.UTC(2026, 0, 5)
  for (let d = 0; d < 3650; d++) {
    const date = new Date(start + d * 86_400_000).toISOString().slice(0, 10)
    const dow = d % 7
    if (dow === 0 || dow === 3) {
      const id = `s${d}`
      sessions.push({ id, discipline: 'strength', date, at: `${date}T12:00:00.000Z`, sessionType: 'Gym A', bodyWeight: 155, durationMinutes: 60 })
      for (let k = 0; k < 18; k++) sets.push({ sessionId: id, exerciseName: ['Squat', 'Bench Press', 'Pull-ups', 'Chest-Supported Row', 'Cable Crunch', 'Overhead Press'][k % 6], weight: 100 + (d % 200), reps: 5 + (k % 5), durationSeconds: null, isWarmup: false })
    }
    if (dow === 1 || dow === 4) {
      const id = `c${d}`
      sessions.push({ id, discipline: 'climbing', date, at: `${date}T19:00:00.000Z`, sessionType: null, bodyWeight: null, durationMinutes: null })
      for (let g = 0; g <= 6; g++) climbs.push({ sessionId: id, grade: `V${g}`, count: 2, attempts: 4, repeatCount: 1, repeatAttempts: 1 })
    }
    for (const q of ['pushups', 'pullups', 'steps10k']) questCompletions.push({ date, questKey: q, at: `${date}T20:00:00.000Z` })
  }
  return { userId: 'u', sessions, sets, climbs, cardio: [], seededPrs: [], checkins: [], questCompletions, state: emptyGameState(), today: '2036-01-01', now: '2036-01-01T00:00:00.000Z' }
}

describe('engine performance', () => {
  // ~165 ms on a laptop; the budget is loose for slow CI runners and only catches an accidental
  // super-linear regression (e.g. an O(n) scan inside the per-event loop).
  it('replays ten years of heavy history within budget', () => {
    const input = tenYears()
    computeGame(input) // warm up the JIT
    const t0 = performance.now()
    const snap = computeGame(input)
    const ms = performance.now() - t0
    expect(snap.metrics['sessions.total']).toBe(2086)
    expect(ms).toBeLessThan(2000)
  })
})
