import { describe, expect, it } from 'vitest'
import { applyGameAction } from './actions'
import { bestLoadout, equipPreview } from './arena'
import { computeGame, type GameSnapshot } from './engine'
import { diffState, eventsForAction, foldEvents } from './events'
import { sessionReward } from './sessionReward'
import { emptyGameState, type GameInput, type GameState } from './types'

const NOW = '2027-02-05T20:00:00.000Z'
function game(dates: string[], state: GameState = emptyGameState(), now = NOW) {
  const sessions = dates.map((date, i) => ({ id: `s${i}`, discipline: 'strength', date, at: `${date}T15:00:00.000Z`, sessionType: null, bodyWeight: 155, durationMinutes: null }))
  const input: GameInput = {
    userId: 'u', sessions, climbs: [], cardio: [], seededPrs: [], checkins: [], questCompletions: [], state, today: now.slice(0, 10), now,
    sets: sessions.flatMap(s => [1, 2, 3].map(() => ({ sessionId: s.id, exerciseName: 'Squat', weight: 135, reps: 5, durationSeconds: null, isWarmup: false }))),
  }
  return computeGame(input)
}

describe('sessionReward', () => {
  it('reports exactly what one more session changed', () => {
    const before = game(['2027-02-01', '2027-02-03']), after = game(['2027-02-01', '2027-02-03', '2027-02-05'])
    const r = sessionReward(before, after)!
    expect(r.xp).toBe(after.totalXp - before.totalXp)
    expect(r.xp).toBeGreaterThan(0)
    expect(r.energy).toBe(6)
    expect(r.week).toEqual({ done: 3, goal: 3, hitNow: true })
    expect(r.power.atk).toBeGreaterThan(0)
    expect(r.chests).toHaveLength(after.chests.length - before.chests.length)
    expect(r.level).toEqual({ from: before.level.level, to: after.level.level })
  })
  it('is null when nothing was earned', () => {
    const g = game(['2027-02-01'])
    expect(sessionReward(g, g)).toBeNull()
  })
})

describe('equipping the best gear', () => {
  // Chests from a few weeks of training, all opened.
  const dates = ['2027-01-05', '2027-01-07', '2027-01-09', '2027-01-12', '2027-01-14', '2027-01-16', '2027-01-19', '2027-01-21', '2027-01-23']
  let state = emptyGameState()
  const ctx = (snapshot: GameSnapshot, now = NOW) => ({ userId: 'u', now, today: now.slice(0, 10), snapshot })
  for (const c of game(dates).unopenedChests) state = applyGameAction(state, { type: 'openChest', chestKey: c.key }, ctx(game(dates, state)))
  const snap = game(dates, state)

  it('previews a gain for an empty slot and nothing for a worn item', () => {
    const item = snap.inventory[0], p = equipPreview(snap, item)!
    expect(p.atk).toBeGreaterThan(0)
    expect(p.to.hp).toBeGreaterThanOrEqual(p.from.hp)
    expect(equipPreview({ ...snap, equipped: { [p.slot]: item } }, item)).toBeNull()
  })
  it('equipBest fills the slots, never lowers power, and has nothing left to do afterwards', () => {
    expect(bestLoadout(snap).length).toBeGreaterThan(0)
    const LATER = '2027-02-05T20:00:01.000Z'
    const next = applyGameAction(state, { type: 'equipBest' }, ctx(snap))
    // It survives the event log unchanged.
    expect(foldEvents(eventsForAction(diffState(state, next), NOW, 'op')).equipLog).toEqual(next.equipLog)
    const worn = game(dates, next, LATER)
    expect(worn.arena.hero.atk).toBeGreaterThan(snap.arena.hero.atk)
    expect(new Set(Object.values(worn.equipped).map(i => i.id)).size).toBe(Object.keys(worn.equipped).length)
    expect(bestLoadout(worn)).toEqual([])
    expect(applyGameAction(next, { type: 'equipBest' }, ctx(worn, LATER))).toBe(next)
  })
})
