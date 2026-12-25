import { describe, expect, it } from 'vitest'
import { applyGameAction, GameActionError } from './actions'
import { computeGame } from './engine'
import { diffState, eventsForAction, foldEvents, type GameEvent } from './events'
import { emptyGameState, type GameInput, type GameSet, type GameState } from './types'

const sess = (id: string, date: string, discipline = 'strength') => ({ id, discipline, date, at: `${date}T10:00:00.000Z`, sessionType: null, bodyWeight: 155, durationMinutes: null })
const set = (sessionId: string, exerciseName = 'Squat', weight: number | null = 315, reps: number | null = 5): GameSet => ({ sessionId, exerciseName, weight, reps, durationSeconds: null, isWarmup: false })

/** A veteran: 40 weeks of 3 sessions with heavy squats and V5 sends, before the new game. */
function history(today = '2026-12-25'): GameInput {
  const sessions: GameInput['sessions'] = []
  const sets: GameSet[] = []
  const climbs: GameInput['climbs'] = []
  for (let w = 0; w < 40; w++) for (let d = 0; d < 3; d++) {
    const date = new Date(Date.UTC(2026, 1, 2) + (w * 7 + d) * 86_400_000).toISOString().slice(0, 10)
    if (d === 2) { sessions.push(sess(`c${w}`, date, 'climbing')); climbs.push({ sessionId: `c${w}`, grade: 'V5', count: 2, attempts: 5, repeatCount: 0, repeatAttempts: 0 }) }
    else { sessions.push(sess(`s${w}${d}`, date)); for (let k = 0; k < 10; k++) sets.push(set(`s${w}${d}`)) }
  }
  return { userId: 'u', sessions, sets, climbs, cardio: [], seededPrs: [{ exerciseName: 'Squat', kind: 'e1rm', value: 365, weight: 365, reps: 1, date: '2024-11-26' }], checkins: [], questCompletions: [], state: emptyGameState(), today, now: `${today}T12:00:00.000Z` }
}
const ctx = (i: GameInput, state: GameState) => ({ userId: 'u', now: i.now, today: i.today, snapshot: computeGame({ ...i, state }) })

describe('new game', () => {
  it('starts at level 1 with nothing earned, but keeps real ability scores', () => {
    const i = history()
    const before = computeGame(i)
    expect(before.level.level).toBeGreaterThan(15)
    const state = applyGameAction(i.state, { type: 'startNewGame' }, ctx(i, i.state))
    const snap = computeGame({ ...i, state })
    expect(snap.level.level).toBe(1)
    expect(snap.totalXp).toBe(0)
    expect(snap.gp).toBe(0)
    expect(snap.unopenedChests).toEqual([])
    expect(snap.unlockedCount).toBe(0)
    expect(snap.weeklyStreak.current).toBe(0)
    expect(snap.stats).toEqual(before.stats)
    expect(snap.gameStart).toBe('2026-12-25')
  })

  it('first session after the start levels up quickly, earns a new-game bonus, and re-earns feats', () => {
    const i = history()
    const state = applyGameAction(i.state, { type: 'startNewGame' }, ctx(i, i.state))
    const next = { ...i, sessions: [...i.sessions, sess('n1', '2026-12-26')], sets: [...i.sets, ...Array.from({ length: 10 }, () => set('n1'))], today: '2026-12-26', now: '2026-12-26T12:00:00.000Z' }
    const snap = computeGame({ ...next, state })
    expect(snap.level.level).toBeGreaterThanOrEqual(2)
    expect(snap.feed.some(f => f.label === 'New game: first session')).toBe(true)
    expect(snap.achievements.find(a => a.def.key === 'sessions.total:1')?.unlockedAt).toBe('2026-12-26T10:00:00.000Z')
    expect(snap.achievements.find(a => a.def.key === 'lift.max.squat:315')?.unlockedAt).not.toBeNull()
    expect(snap.unopenedChests.every(c => c.key.startsWith('2026-12-25/'))).toBe(true)
  })

  it('PRs still compare against real history (no fake PRs right after starting)', () => {
    const i = history()
    const state = applyGameAction(i.state, { type: 'startNewGame' }, ctx(i, i.state))
    const next = { ...i, sessions: [...i.sessions, sess('n1', '2026-12-26')], sets: [...i.sets, set('n1', 'Squat', 315, 5)], today: '2026-12-26' }
    expect(computeGame({ ...next, state }).metrics['pr.count'] ?? 0).toBe(0)
  })

  it('leaves old inventory, chests and arena behind but keeps goal settings, via the event log', () => {
    const i = history()
    let state = emptyGameState()
    let events: GameEvent[] = []
    let t = Date.parse('2026-12-25T08:00:00.000Z')
    const step = (a: Parameters<typeof applyGameAction>[1]) => {
      const now = new Date(t += 1000).toISOString()
      const next = applyGameAction(state, a, { userId: 'u', now, today: i.today, snapshot: computeGame({ ...i, state, now }) })
      events = [...events, ...eventsForAction(diffState(state, next), now, `b${events.length}`)]
      state = next
      expect(foldEvents(events)).toEqual(state)
    }
    step({ type: 'openChest', chestKey: computeGame({ ...i, state }).unopenedChests[0].key })
    step({ type: 'setQuestTargets', weeklySessions: 4 })
    step({ type: 'arenaFight' })
    step({ type: 'startNewGame' })
    const folded = foldEvents(events)
    expect(folded.items).toEqual([])
    expect(folded.arena.fights).toBe(0)
    expect(folded.questTargetLog.some(e => e.weeklySessions === 4)).toBe(true)
    expect(() => applyGameAction(state, { type: 'startNewGame' }, ctx(i, state))).toThrow(GameActionError)
  })
})
