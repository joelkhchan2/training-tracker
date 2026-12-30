import { describe, expect, it } from 'vitest'
import { applyGameAction, type GameAction } from './actions'
import { addDays, daysBetween } from './dates'
import { computeGame } from './engine'
import { cleanDelta, diffState, eventsForAction, foldEvents, type GameEvent } from './events'
import { RULESETS } from './rules'
import { emptyGameState, type GameInput, type GameState, type QuestTargetEntry, type WeekStartDay } from './types'
import { calendarWeek, chosenWeekStart, weekCalendar, weekdayOf, weekStartChangeDate } from './weeks'

const range = (from: string, n: number) => Array.from({ length: n }, (_, i) => addDays(from, i))
const change = (log: QuestTargetEntry[], today: string, day: WeekStartDay): QuestTargetEntry[] => {
  const from = weekStartChangeDate(log, today, day)
  return [...log.filter(e => e.from !== from), { ...log.find(e => e.from === from), from, weekStart: day }]
}
/** Lengths of the weeks over a stretch of days, checking that weeks never overlap or leave a gap. */
function lengths(log: QuestTargetEntry[], from: string, days: number): number[] {
  const w = weekCalendar(log)
  const out: number[] = []
  for (let s = w.start(from); s < addDays(from, days); s = w.shift(s, 1)) {
    const end = w.end(s)
    for (const d of range(s, daysBetween(s, end) + 1)) expect([d, w.start(d)]).toEqual([d, s])
    expect(w.shift(w.shift(s, 1), -1)).toBe(s)
    expect(w.between(s, w.shift(s, 1))).toBe(1)
    out.push(daysBetween(s, end) + 1)
  }
  return out
}

describe('the week calendar', () => {
  it('starts on Monday until told otherwise', () => {
    const w = weekCalendar([{ from: '2026-01-01', steps: 9000 }])
    expect([w.start('2027-01-03'), w.start('2027-01-04'), w.end('2027-01-04'), w.shift('2027-01-04', -8)]).toEqual(['2026-12-28', '2027-01-04', '2027-01-10', '2026-11-09'])
  })
  it('gives every day exactly one week, whatever day the change is made and in whichever direction', () => {
    for (const today of range('2026-12-28', 7)) {
      const sunday = change([], today, 'sunday')
      expect(sunday[0].from > today).toBe(true)
      expect(weekdayOf(sunday[0].from)).toBe(6)
      expect(weekCalendar(sunday).start(today)).toBe(weekCalendar([]).start(today))
      expect(lengths(sunday, '2026-12-07', 60).filter(n => n !== 7)).toEqual([6])
      for (const later of range('2027-02-01', 7)) {
        const back = change(sunday, later, 'monday')
        expect(weekCalendar(back).start(later)).toBe(weekCalendar(sunday).start(later))
        expect(lengths(back, '2026-12-07', 100).filter(n => n !== 7)).toEqual([6, 8])
        // Far apart weeks are still counted right.
        expect(weekCalendar(back).between('2026-01-05', '2028-01-03')).toBe(104)
      }
    }
  })
  it('changing your mind before the change counts leaves no trace, however often', () => {
    let log: QuestTargetEntry[] = []
    for (const day of ['sunday', 'monday', 'sunday', 'monday'] as const) log = change(log, '2026-12-30', day)
    expect(chosenWeekStart(log)).toBe('monday')
    expect(lengths(log, '2026-12-07', 60).every(n => n === 7)).toBe(true)
    log = change(log, '2026-12-30', 'sunday')
    expect(weekCalendar(log).start('2027-01-05')).toBe('2027-01-03')
  })
  it('ignores a change dated on another weekday', () => {
    expect(weekCalendar([{ from: '2027-01-05', weekStart: 'sunday' }]).start('2027-01-13')).toBe('2027-01-11')
    expect(cleanDelta({ t: 'targets', entry: { from: '2027-01-03', weekStart: 'friday' } })).toEqual({ t: 'targets', entry: { from: '2027-01-03' } })
  })
  it('shows the seven calendar days in the chosen order', () => {
    expect(calendarWeek('2026-12-30', 'sunday')).toEqual(range('2026-12-27', 7))
    expect(calendarWeek('2026-12-27', 'sunday')[0]).toBe('2026-12-27')
    expect(calendarWeek('2027-01-03', 'monday')).toEqual(range('2026-12-28', 7))
  })
  it('gives weeks that start on a Sunday the rules of the Monday after, so a new ruleset starts with a week', () => {
    const w = weekCalendar([{ from: '2027-01-03', weekStart: 'sunday' }])
    expect([w.rulesDate('2026-12-28'), w.rulesDate('2027-01-03')]).toEqual(['2026-12-28', '2027-01-04'])
    expect(RULESETS.filter(r => r.weekly !== RULESETS[0].weekly).every(r => weekdayOf(r.effectiveFrom) === 0)).toBe(true)
  })
})

describe('changing the week start', () => {
  const at = (d: string) => `${d}T15:00:00.000Z`
  function input(dates: string[], today: string, state: GameState): GameInput {
    const sessions = dates.map((date, i) => ({ id: `s${i}`, discipline: ['strength', 'climbing', 'cardio'][i % 3], date, at: at(date), sessionType: null, bodyWeight: 155, durationMinutes: null }))
    return {
      userId: 'u', sessions, sets: sessions.filter(s => s.discipline === 'strength').map(s => ({ sessionId: s.id, exerciseName: 'Squat', weight: 135, reps: 5, durationSeconds: null, isWarmup: false })),
      climbs: sessions.filter(s => s.discipline === 'climbing').map(s => ({ sessionId: s.id, grade: 'V3', count: 2, attempts: 5, repeatCount: 0, repeatAttempts: 0 })),
      cardio: sessions.filter(s => s.discipline === 'cardio').map(s => ({ sessionId: s.id, activity: 'Run', durationMinutes: 30, distanceKm: 5 })),
      seededPrs: [], checkins: [], questCompletions: [], state, today, now: `${today}T20:00:00.000Z`,
    }
  }
  /** Runs an action the way the app does: through the event log. */
  function act(events: GameEvent[], dates: string[], today: string, action: GameAction): GameEvent[] {
    const state = foldEvents(events)
    const now = `${today}T20:00:00.000Z`
    const after = applyGameAction(state, action, { userId: 'u', now, today, snapshot: computeGame(input(dates, today, state)) })
    return [...events, ...eventsForAction(diffState(state, after), now, `b${events.length}`)]
  }
  // Four sessions a week, Sundays included, from October to the last day of 2026.
  const dates = range('2026-10-05', 87).filter(d => [0, 2, 4, 6].includes(weekdayOf(d)))

  it('never changes what was already earned, on any day of the week', () => {
    for (const today of range('2026-12-25', 7)) {
      const past = dates.filter(d => d <= today)
      const before = computeGame(input(past, today, emptyGameState()))
      const after = computeGame(input(past, today, foldEvents(act([], past, today, { type: 'setWeekStart', day: 'sunday' }))))
      const { trainingWeek: a, ...restA } = after
      const { trainingWeek: b, ...restB } = before
      expect(restA).toEqual(restB)
      expect(before.chests.some(c => c.key.startsWith('weekly:'))).toBe(true)
      expect(a.recent).toEqual(b.recent)
      expect(a.counted.from).toBe(b.counted.from)
      expect([a.startDay, a.days[0].date]).toEqual(['sunday', calendarWeek(today, 'sunday')[0]])
    }
  })
  it('counts Sunday to Saturday from the next Sunday on, and keeps the streak', () => {
    const events = act([], dates.filter(d => d <= '2026-12-30'), '2026-12-30', { type: 'setWeekStart', day: 'sunday' })
    const more = ['2027-01-01', '2027-01-03', '2027-01-06', '2027-01-09']
    const s = computeGame(input([...dates, ...more], '2027-01-09', foldEvents(events)))
    expect(s.weeklyStreak).toMatchObject({ thisWeekSessions: 3, goal: 3, current: 14 })
    expect(s.trainingWeek.counted).toEqual({ from: '2027-01-03', to: '2027-01-09', next: '2027-01-10' })
    expect(s.trainingWeek.recent.at(-1)).toMatchObject({ week: '2026-12-28', goal: 3 })
    expect(computeGame(input([...dates, ...more], '2027-01-10', foldEvents(events))).weeklyStreak.thisWeekSessions).toBe(0)
  })
  it('keeps a new goal and a wager that were waiting', () => {
    const past = ['2026-12-28']
    let events = act([], past, '2026-12-30', { type: 'setQuestTargets', weeklySessions: 5 })
    events = act(events, past, '2026-12-30', { type: 'setWeekStart', day: 'sunday' })
    const s = computeGame(input(past, '2026-12-30', foldEvents(events)))
    expect([s.goals.weeklySessions, s.goals.nextWeeklySessions]).toEqual([3, 5])
    expect(computeGame(input(past, '2027-01-03', foldEvents(events))).weeklyStreak.goal).toBe(5)
    // Set after the change, the goal starts with the new kind of week too.
    events = act(events, past, '2026-12-30', { type: 'setQuestTargets', weeklySessions: 4 })
    expect(computeGame(input(past, '2027-01-03', foldEvents(events))).weeklyStreak.goal).toBe(4)

    const staked = { ...emptyGameState(), wagers: [{ week: '2026-12-28', stake: 5, at: at('2026-12-28'), date: '2026-12-28' }], questTargetLog: change([], '2026-12-30', 'sunday') }
    expect(computeGame(input(['2026-12-28', '2026-12-30'], '2027-01-02', staked)).wager?.status).toBe('open')
    expect(computeGame(input(['2026-12-28', '2026-12-30', '2027-01-02'], '2027-01-02', staked)).wager?.status).toBe('won')
  })
  it('survives a new game, and does nothing when the day is already chosen', () => {
    let events = act([], [], '2026-12-30', { type: 'setWeekStart', day: 'sunday' })
    expect(act(events, [], '2026-12-30', { type: 'setWeekStart', day: 'sunday' })).toHaveLength(events.length)
    events = act(events, [], '2027-01-20', { type: 'startNewGame' })
    expect(chosenWeekStart(foldEvents(events).questTargetLog)).toBe('sunday')
  })
})
