import { describe, expect, it } from 'vitest'
import { computeGame } from './engine'
import { emptyGameState, type GameInput, type GameState } from './types'

type S = [name: string, weight: number | null, reps: number | null, seconds?: number]
type C = [grade: string, count: number, attempts: number, repeatCount?: number | null, repeatAttempts?: number | null]
function game(days: { date: string; sets?: S[]; climbs?: C[] }[], state: Partial<GameState> = {}) {
  const input: GameInput = {
    userId: 'u', cardio: [], seededPrs: [], checkins: [], questCompletions: [], state: { ...emptyGameState(), ...state }, today: '2027-06-30', now: '2027-06-30T20:00:00.000Z',
    sessions: days.map((d, i) => ({ id: `s${i}`, discipline: d.climbs ? 'climbing' : 'strength', date: d.date, at: `${d.date}T10:00:00.000Z`, sessionType: null, bodyWeight: 150, durationMinutes: null })),
    sets: days.flatMap((d, i) => (d.sets ?? []).map(([exerciseName, weight, reps, durationSeconds = null as never]) => ({ sessionId: `s${i}`, exerciseName, weight, reps, durationSeconds, isWarmup: false }))),
    climbs: days.flatMap((d, i) => (d.climbs ?? []).map(([grade, count, attempts, repeatCount = 0, repeatAttempts = 0]) => ({ sessionId: `s${i}`, grade, count, attempts, repeatCount, repeatAttempts }))),
  }
  const snap = computeGame(input)
  return { snap, value: (metric: string) => snap.achievements.find(a => a.def.metric === metric)!.value }
}

describe('achievements added in December 2026', () => {
  it('counts only flashes that the logged tries prove', () => {
    // 3 sends in 4 tries: at most one send took a second try, so at least 2 were flashes.
    const g = game([{ date: '2027-01-05', climbs: [['V3', 3, 4], ['V5', 1, 2]] }])
    expect(g.value('climb.flashes')).toBe(2)
    expect(g.value('climb.maxFlashPlus1')).toBe(4)
  })

  it('leaves repeats, and rows that do not say, out of flashes and grade counts', () => {
    const g = game([{ date: '2027-01-05', climbs: [['V5', 4, 4, 3, 3], ['V6', 2, 2, null, null]] }])
    expect(g.value('climb.flashes')).toBe(1)
    expect(g.value('climb.sendsFrom.5')).toBe(1)
    expect(g.value('climb.sendsFrom.6')).toBe(0)
  })

  it('counts a send towards its own grade and every one below it', () => {
    const g = game([{ date: '2027-01-05', climbs: [['V6', 2, 9], ['V4', 3, 5]] }])
    expect([4, 5, 6, 7].map(n => g.value(`climb.sendsFrom.${n}`))).toEqual([5, 2, 2, 0])
  })

  it('adds up the big three once all three lifts are logged', () => {
    const two: S[] = [['Squat', 300, 1], ['Bench Press', 200, 1]]
    expect(game([{ date: '2027-01-05', sets: two }]).value('total.big3')).toBe(0)
    expect(game([{ date: '2027-01-05', sets: two }, { date: '2027-01-08', sets: [['Barbell Deadlift', 400, 1]] }]).value('total.big3')).toBe(930)
  })

  it('tracks core work, loaded hangs, weighted dips and tonnage', () => {
    const g = game([{ date: '2027-01-05', sets: [['Hanging Leg Raises', null, 16], ['Toe to Bars', null, 9], ['Max Hang 20mm', 35, null, 9], ['Max Hang 20mm', 90, null, 2], ['Parallel Bar Dips', 25, 6], ['Squat', 200, 10]] }])
    expect(['set.maxReps.legraises', 'set.maxReps.toestobar', 'hang.addedMax', 'dips.addedMax', 'session.tonnage', 'sets.group.Core'].map(g.value)).toEqual([16, 9, 35, 25, 2150, 2])
  })

  it('counts a week once when chest, back, shoulders, legs and core were all trained', () => {
    const a: S[] = [['Bench Press', 100, 5], ['Pull-ups', null, 5], ['Squat', 200, 5]]
    const b: S[] = [['Overhead Press', 80, 5], ['Cable Crunch', 80, 12]]
    const g = game([{ date: '2027-01-05', sets: a }, { date: '2027-01-07', sets: b }, { date: '2027-01-08', sets: [...a, ...b] }, { date: '2027-01-12', sets: a }])
    expect(g.value('weeks.fullBody')).toBe(1)
  })

  it('keeps all-time bests on the snapshot after a new game', () => {
    const g = game([{ date: '2027-01-05', sets: [['Squat', 315, 1]] }, { date: '2027-06-10', sets: [['Squat', 225, 1]] }], { gameStart: '2027-06-01' })
    expect(g.value('lift.max.squat')).toBe(225)
    expect(g.snap.lifetime['lift.max.squat']).toBe(315)
  })

  it('never pays out before the release date', () => {
    const g = game([{ date: '2026-06-05', climbs: [['V8', 1, 1]] }])
    expect(g.snap.achievements.find(a => a.def.key === 'climb.maxFlashPlus1:9')!.unlockedAt?.slice(0, 10)).toBe('2026-12-28')
  })
})
