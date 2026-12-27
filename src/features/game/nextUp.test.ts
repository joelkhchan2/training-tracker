import { describe, expect, it } from 'vitest'
import { computeGame, emptyGameState, type GameSnapshot } from '../../domain/game'
import { nextUp } from './nextUp'

const base = computeGame({ userId: 'u', sessions: [], sets: [], climbs: [], cardio: [], seededPrs: [], checkins: [], questCompletions: [], state: emptyGameState(), today: '2027-02-05', now: '2027-02-05T12:00:00.000Z' })
const snap = (p: Partial<GameSnapshot>): GameSnapshot => ({ ...base, ...p })
const week = (p: Partial<GameSnapshot['weeklyStreak']>) => ({ ...base.weeklyStreak, goal: 3, thisWeekSessions: 0, repairable: null, ...p })

describe('nextUp', () => {
  it('puts a streak that can still be saved first, counting only the sessions still missing', () => {
    expect(nextUp(snap({ weeklyStreak: week({ thisWeekSessions: 2, repairable: { streak: 6, sessionsNeeded: 4 } }) })))
      .toEqual({ text: '2 more sessions this week to restore your 6-week streak.', urgent: true })
  })
  it('then the weekly goal when it is close, with an open wager', () => {
    expect(nextUp(snap({ weeklyStreak: week({ thisWeekSessions: 2 }), wager: { stake: 25, payout: 50, status: 'open' } }))?.text)
      .toBe("1 more session hits this week's goal and wins your wager (50 GP).")
  })
  it('then a boss, when there is energy to fight it', () => {
    const done = week({ thisWeekSessions: 3 })
    expect(nextUp(snap({ weeklyStreak: done, arena: { ...base.arena, stage: 10, energy: 4 } }))?.text).toMatch(/Sandbagger is waiting/)
    expect(nextUp(snap({ weeklyStreak: done, nextGoals: [], arena: { ...base.arena, stage: 10, energy: 0 } }))).toBeNull()
  })
})
