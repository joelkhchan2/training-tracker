// Energy that comes back with time, the training plan, bonus quests and the weekly bounty.
import { describe, expect, it } from 'vitest'
import { applyGameAction, type GameAction } from './actions'
import { arenaBounties, energyBalance, type EnergyEvent } from './arena'
import { BONUS_QUESTS, bonusQuestFor } from './bonus'
import { addDays } from './dates'
import { computeGame } from './engine'
import { cleanPlan, diffState, eventsForAction, foldEvents, type GameEvent } from './events'
import { RULESET_V1_1, RULESET_V2 } from './rules'
import { sessionReward } from './sessionReward'
import { dayStatus } from './trainingWeek'
import { weekCalendar } from './weeks'
import { emptyGameState, type ArenaClaim, type GameInput, type GameState, type TrainingPlan } from './types'

const refill = RULESET_V1_1.energy.refill!
const T0 = '2027-02-01T00:00:00.000Z'
const at = (h: number) => new Date(Date.parse(T0) + h * 3_600_000).toISOString()
const claim = (h: number, fights: number, p: Partial<ArenaClaim> = {}): ArenaClaim => ({ at: at(h), fights, fromFight: 0, wins: fights, losses: 0, gp: 0, stageBefore: 1, stageAfter: 1, progressAfter: 0, bosses: [], ...p })
const energy = (h: number, earn: EnergyEvent[] = [], claims: ArenaClaim[] = []) => energyBalance(earn, claims, [{ from: T0, refill }], at(h))
const session = (h: number, amount = 6): EnergyEvent => ({ at: at(h), amount, cap: 30, session: true })

function inp(dates: string[], today: string, state: Partial<GameState> = {}, p: Partial<GameInput> = {}): GameInput {
  const sessions = dates.map((date, i) => ({ id: `s${i}`, discipline: 'strength', date, at: `${date}T15:00:00.000Z`, sessionType: null, bodyWeight: 155, durationMinutes: null }))
  return {
    userId: 'u', sessions, sets: sessions.map(s => ({ sessionId: s.id, exerciseName: 'Squat', weight: 135, reps: 5, durationSeconds: null, isWarmup: false })),
    climbs: [], cardio: [], seededPrs: [], checkins: [], questCompletions: [], state: { ...emptyGameState(), ...state }, today, now: `${today}T20:00:00.000Z`, ...p,
  }
}
const act = (i: GameInput, a: GameAction) => applyGameAction(i.state, a, { userId: i.userId, now: i.now, today: i.today, snapshot: computeGame(i) })
const planned = (days: number[], backup: number | null = null, from = '2027-01-01'): Partial<GameState> => ({ questTargetLog: [{ from, plan: { days, backup } }] })
const labels = (i: GameInput) => computeGame(i).feed.filter(e => e.kind === 'bonus').map(e => e.label)

describe('energy that comes back with time', () => {
  it('gives one every 12 hours and stops at its own limit, far below the bank', () => {
    expect([0, 11.9, 12, 24, 95.9, 96, 5000].map(h => energy(h).available)).toEqual([0, 0, 1, 2, 7, 8, 8])
  })
  it('runs twice as fast for three days after a session', () => {
    const a = energy(24, [session(0, 0)])
    expect(a.available).toBe(4)
    expect(a.fastUntil).toBe(at(72))
    expect(energy(78, [session(0, 0)], [claim(60, 8)]).available).toBe(energy(60, [session(0, 0)]).available - 8 + 2)
  })
  it('never adds to, or takes from, a bank that training filled past the limit', () => {
    expect(energy(48, [session(0), session(1), session(2)]).available).toBe(18)
    expect(energy(48, [session(0), session(1), session(2)]).nextAt).toBeNull()
  })
  it('does not save up time while it is full', () => {
    // Full at 96 h; spent at 200 h: the next one is due a whole 12 hours later.
    const e = energy(201, [], [claim(200, 8)])
    expect([e.available, e.nextAt]).toEqual([0, at(212)])
  })
  it('says when the next one is due, and gives it then', () => {
    for (const [h, earn] of [[5, []], [3, [session(0, 1)]], [70, [session(0, 1)]], [71, [session(0, 1)]]] as [number, EnergyEvent[]][]) {
      const claims = h > 60 ? [claim(69, 7)] : []
      const e = energy(h, earn, claims)
      const due = (Date.parse(e.nextAt!) - Date.parse(T0)) / 3_600_000
      expect(energy(due - 0.01, earn, claims).available).toBe(e.available)
      expect(energy(due, earn, claims).available).toBe(e.available + 1)
    }
  })
  it('pays off a debt before it can be spent, and is not counted as earned', () => {
    const e = energy(24, [], [claim(1, 5)])
    expect(e).toMatchObject({ available: 0, debt: 3, earnedTotal: 0 })
  })
  it('gives nothing for a time before it existed or after now', () => {
    expect(energyBalance([], [], [{ from: at(500), refill }], at(10)).available).toBe(0)
    expect(energyBalance([], []).nextAt).toBeNull()
  })
  it('a fresh game has fights to do without training, and training still gives most of a week', () => {
    expect(computeGame(inp([], '2027-02-10')).arena.energy).toBe(refill.upTo)
    // The most time can give in a week of daily visits, against four sessions and a few quests.
    expect(7 * 24 / refill.everyHours * refill.fasterTimes).toBeLessThanOrEqual(4 * RULESET_V2.energy.perSession + 4)
  })
  it('what time gave while you trained is not shown as earned by the session', () => {
    const before = computeGame({ ...inp([], '2027-02-10', { arena: { stage: 1, progress: 0, fights: 8, maxStage: 1, claims: [{ ...claim(0, 8), at: '2027-02-10T08:00:00.000Z' }] } }), now: '2027-02-10T09:00:00.000Z' })
    const after = computeGame({ ...inp(['2027-02-10'], '2027-02-10', { arena: { stage: 1, progress: 0, fights: 8, maxStage: 1, claims: [{ ...claim(0, 8), at: '2027-02-10T08:00:00.000Z' }] } }), now: '2027-02-10T23:00:00.000Z' })
    expect(after.arena.energy - before.arena.energy).toBeGreaterThan(6)
    expect(sessionReward(before, after)!.energy).toBe(6)
  })
})

describe('training plan', () => {
  // 2027-02-01 is a Monday.
  it('pays for a planned day, once a day, and not for any other day', () => {
    const p = planned([0, 2, 4])
    expect(labels(inp(['2027-02-01'], '2027-02-01', p))).toContain('Trained on a planned day')
    expect(labels(inp(['2027-02-01', '2027-02-01'], '2027-02-01', p)).filter(l => l === 'Trained on a planned day')).toHaveLength(1)
    expect(labels(inp(['2027-02-02'], '2027-02-02', planned([0, 2], null, '2027-02-02')))).not.toContain('Trained on a planned day')
  })
  it('welcomes you back within three days of a missed day, and missing never pays more than going', () => {
    const p = planned([0, 2])
    const back = inp(['2027-02-01', '2027-02-05'], '2027-02-05', p) // missed Wednesday, trained Friday
    expect(labels(back)).toContain('Bounced back after a missed day')
    expect(labels(inp(['2027-02-01', '2027-02-04', '2027-02-05'], '2027-02-05', p)).filter(l => l.startsWith('Bounced'))).toHaveLength(1)
    expect(labels(inp(['2027-02-01', '2027-02-03', '2027-02-05'], '2027-02-05', p))).not.toContain('Bounced back after a missed day')
    const onDay = inp(['2027-02-01', '2027-02-03'], '2027-02-05', p)
    expect(computeGame(back).totalXp - computeGame(onDay).totalXp).toBeLessThanOrEqual(10) // only the extra feat for a first bounce back
  })
  it('counts the backup day only after a miss', () => {
    const p = planned([0, 2], 5)
    expect(labels(inp(['2027-02-01', '2027-02-06'], '2027-02-06', p))).toContain('Backup day used')
    expect(labels(inp(['2027-02-01', '2027-02-03', '2027-02-06'], '2027-02-06', p))).not.toContain('Backup day used')
  })
  it('the first plan starts today, a change tomorrow, and the same plan again changes nothing', () => {
    const i = inp([], '2027-02-01')
    const plan: TrainingPlan = { days: [0, 3], backup: 5 }
    const first = act(i, { type: 'setQuestTargets', plan })
    expect(first.questTargetLog).toEqual([{ from: '2027-02-01', plan }])
    expect(act({ ...i, state: first }, { type: 'setQuestTargets', plan })).toBe(first)
    const second = act({ ...i, state: first }, { type: 'setQuestTargets', plan: { days: [1], backup: null } })
    const w = computeGame({ ...i, state: second }).trainingWeek
    expect([w.plan, w.nextPlan?.days]).toEqual([plan, [1]])
    expect(w.days.map(d => d.planned)).toEqual([true, true, false, false, false, false, false])
  })
  it('cleans a plan read from the log', () => {
    expect(cleanPlan({ days: [3, 0, 3, 9, 'x', 1.5], backup: 0 })).toEqual({ days: [0, 3], backup: null })
    expect(cleanPlan({ days: [], backup: 2 })).toEqual({ days: [], backup: 2 })
    expect(cleanPlan('mon')).toBeNull()
  })
  it('says what today is', () => {
    const status = (dates: string[], today: string, p: Partial<GameState> = planned([0, 2, 4], 5)) => dayStatus(computeGame(inp(dates, today, p)).trainingWeek, today)
    expect(status([], '2027-02-01')).toEqual({ kind: 'planned' })
    expect(status(['2027-02-01'], '2027-02-01')).toEqual({ kind: 'trained', next: 2 })
    expect(status(['2027-02-01'], '2027-02-02')).toEqual({ kind: 'rest', next: 2 })
    expect(status(['2027-02-01'], '2027-02-04')).toEqual({ kind: 'missed', day: 2, backup: 5, next: 4 })
    expect(status(['2027-02-01', '2027-02-04'], '2027-02-06')).toEqual({ kind: 'missed', day: 4, backup: 5, next: 0 })
    expect(status(['2027-02-01'], '2027-02-02', {})).toEqual({ kind: 'noPlan' })
  })
  it('suggests the days you already train on and counts finished weeks against the goal', () => {
    const dates = [0, 1, 2, 3].flatMap(k => [addDays('2027-01-04', k * 7), addDays('2027-01-06', k * 7), addDays('2027-01-08', k * 7)]).filter(d => d !== '2027-01-22')
    const w = computeGame(inp(dates, '2027-02-02')).trainingWeek
    expect(w.usual).toEqual([0, 2, 4])
    expect(w.recent.map(x => x.sessions)).toEqual([3, 3, 2, 3])
    expect(w.recent[0]).toEqual({ week: '2027-01-04', sessions: 3, goal: 3 })
  })
  it('weeks at the goal add up across a missed week', () => {
    const weeks = ['2027-01-04', '2027-01-11', '2027-02-01'].flatMap(w => [0, 1, 2].map(d => addDays(w, d)))
    const s = computeGame(inp(weeks, '2027-02-04'))
    expect([s.metrics['weeks.goalMet'], s.weeklyStreak.current]).toEqual([3, 1])
  })
})

describe('daily bonus quest', () => {
  it('goes through the whole pool before repeating, and never repeats the day after', () => {
    for (const u of ['a', 'b', 'c']) {
      const keys = Array.from({ length: 200 }, (_, i) => bonusQuestFor(u, addDays('2027-01-01', i)).key)
      for (let i = 1; i < keys.length; i++) expect(keys[i]).not.toBe(keys[i - 1])
      expect(new Set(keys.slice(0, 2 * BONUS_QUESTS.length)).size).toBe(BONUS_QUESTS.length)
    }
  })
  it('pays once, can be undone, and survives the event log', () => {
    const i = inp([], '2027-02-01')
    const key = computeGame(i).bonusQuest!.key
    const base = computeGame(i)
    let events: GameEvent[] = []
    const step = (s: GameState, a: GameAction, now: string) => {
      const next = applyGameAction(s, a, { userId: 'u', now, today: i.today, snapshot: computeGame({ ...i, state: s, now }) })
      events = [...events, ...eventsForAction(diffState(s, next), now, `b${events.length}`)]
      const folded = foldEvents(events)
      expect(folded.bonus).toEqual(next.bonus)
      return folded
    }
    const done = step(i.state, { type: 'setBonusQuest', key, done: true }, '2027-02-01T12:00:00.000Z')
    const s = computeGame({ ...i, state: done })
    expect(s.bonusQuest).toMatchObject({ key, done: true })
    expect(s.xpByCategory.quest - base.xpByCategory.quest).toBe(RULESET_V2.xp.quest)
    expect(s.dailyClearStreak).toBe(0)
    expect(step(done, { type: 'setBonusQuest', key, done: true }, '2027-02-01T12:01:00.000Z')).toEqual(done)
    const undone = step(done, { type: 'setBonusQuest', key, done: false }, '2027-02-01T12:02:00.000Z')
    expect(computeGame({ ...i, state: undone }).totalXp).toBe(base.totalXp)
    expect(() => act(i, { type: 'setBonusQuest', key: 'b_nope', done: true })).toThrow(/not available/)
  })
})

describe('weekly arena bounty', () => {
  it('pays once in the week the wins add up, by the local date of the fight', () => {
    const claims = [
      claim(0, 0, { at: '2027-02-08T03:00:00.000Z', date: '2027-02-07', wins: 15 }), // Sunday night, already Monday in UTC
      claim(0, 0, { at: '2027-02-09T03:00:00.000Z', date: '2027-02-08', wins: 15 }),
      claim(0, 0, { at: '2027-02-10T03:00:00.000Z', date: '2027-02-09', wins: 15 }),
      claim(0, 0, { at: '2027-02-11T03:00:00.000Z', date: '2027-02-10', wins: 15 }),
    ]
    const b = arenaBounties(claims, weekCalendar([]))
    expect(b.met).toEqual([{ week: '2027-02-08', at: '2027-02-10T03:00:00.000Z' }])
    expect(b.wins.get('2027-02-01')).toBe(15)
    const s = computeGame(inp([], '2027-02-11', { arena: { stage: 1, progress: 0, fights: 60, maxStage: 1, claims } }))
    expect(s.ledger.filter(e => e.source.startsWith('bounty:')).map(e => [e.currency, e.amount])).toEqual([['gp', 25], ['reroll', 1]])
    expect(s.arena.bounty).toEqual({ wins: 45, target: 20, gp: 25, rerollTokens: 1 })
    expect(s.xpByCategory.other).toBe(0)
  })
})

describe('weekly quests from January 2027', () => {
  const weeks = Array.from({ length: 5 }, (_, k) => [0, 1, 2].map(d => addDays('2027-01-04', k * 7 + d))).flat()
  it('draws three a week, gives the chest with one left over, and offers the plan only to people with one', () => {
    let plan = 0, chests = 0
    for (let u = 0; u < 60; u++) {
      const i = inp(weeks, '2027-02-03', planned([0, 1, 2]))
      const extra = i.sessions.slice(-3).flatMap(x => ['Bench Press', 'Barbell Row', 'Overhead Press', 'Cable Crunch', 'Cable Crunch'].map(exerciseName => ({ ...i.sets[0], sessionId: x.id, exerciseName })))
      const s = computeGame({ ...i, sets: [...i.sets, ...extra], userId: `u${u}` })
      expect(s.weeklyQuests.length).toBe(4)
      expect(s.weeklySlack).toBe(1)
      if (s.weeklyQuests.some(q => q.key === 'w_plan')) plan++
      const done = s.weeklyQuests.filter(q => q.done).length
      const chest = s.chests.some(c => c.key === 'weekly:2027-02-01')
      expect(chest).toBe(done >= 3)
      if (chest) chests++
      expect(computeGame({ ...inp(weeks, '2027-02-03'), userId: `u${u}` }).weeklyQuests.some(q => q.key === 'w_plan')).toBe(false)
    }
    expect(plan).toBeGreaterThan(10)
    expect(chests).toBeGreaterThan(0)
  })
  it('leaves the quests of earlier weeks as they were', () => {
    const w = computeGame(inp(weeks.map(d => addDays(d, -42)), '2026-12-30')).weeklyQuests
    expect(w.map(q => q.key).filter(k => ['w_plan', 'w_core', 'w_balance', 'w_newsends', 'w_grades'].includes(k))).toEqual([])
    expect(w.length).toBe(3)
  })
})
