import { describe, expect, it } from 'vitest'
import { bodyWeightAt, bodyWeightSeries, exerciseProgress, mainLifts, recordsBySession, weeklySetsByGroup, type TrainingRows } from './exerciseProgress'
import { gradeMilestones, hardSendsByMonth, type ClimbRow } from './climbingProgress'
import { strengthStanding } from './strengthStandards'
import { muscleGroupFor } from './volume'

const TODAY = '2026-12-28'
type Set = [name: string, weight: number | null, reps: number | null, seconds?: number | null, warmup?: boolean]
function rows(days: Record<string, Set[]>, extra: Partial<TrainingRows> = {}): TrainingRows {
  return {
    sessions: Object.keys(days).map(date => ({ id: `s${date}`, date, discipline: 'strength', bodyWeight: 150 })),
    sets: Object.entries(days).flatMap(([date, sets]) => sets.map(([exerciseName, weight, reps, durationSeconds = null, isWarmup = false]) => ({ sessionId: `s${date}`, exerciseName, weight, reps, durationSeconds, isWarmup }))),
    checkins: [], seededPrs: [], ...extra,
  }
}
const one = (r: TrainingRows) => exerciseProgress(r, TODAY)[0]

describe('exerciseProgress', () => {
  it('judges a lift by estimated 1RM, ignoring warm-ups and very long sets', () => {
    const e = one(rows({ '2026-12-20': [['Squat', 300, 5], ['Squat', 400, 1, null, true], ['Squat', 200, 30]] }))
    expect(e).toMatchObject({ measure: 'load', estimates1rm: true, lift: 'squat', group: 'Legs' })
    expect(e.best).toMatchObject({ value: 350, weight: 300, reps: 5 })
  })

  it('counts sets above 12 reps as 12, and never drops a session', () => {
    const e = one(rows({ '2026-09-21': [['External Rotation', 16.5, 12]], '2026-09-28': [['External Rotation', 16.5, 10]], '2026-12-07': [['External Rotation', 11, 15], ['External Rotation', 11, 12]], '2026-12-14': [['External Rotation', null, 20]] }))
    expect(e.points.map(p => [p.date, p.value, p.reps])).toEqual([['2026-09-21', 23.1, 12], ['2026-09-28', 22, 10], ['2026-12-07', 15.4, 15]])
    expect(e.sessions.map(s => s.date)).toEqual(['2026-09-21', '2026-09-28', '2026-12-07', '2026-12-14'])
    expect(e.recent).toBe(15.4)
  })

  it('judges bodyweight work by reps and holds by time', () => {
    const [a, b] = exerciseProgress(rows({ '2026-12-20': [['Hanging Leg Raises', null, 12], ['Plank', null, null, 90]], '2026-12-22': [['Hanging Leg Raises', null, 15]] }), TODAY)
    expect(a).toMatchObject({ measure: 'reps', best: { value: 15, date: '2026-12-22' } })
    expect(b).toMatchObject({ measure: 'hold', best: { value: 90 }, bestHold: { seconds: 90 } })
  })

  it('puts weighted and bodyweight pull-ups on one scale through body weight', () => {
    const e = one(rows({ '2026-12-01': [['Pull-ups', null, 10]], '2026-12-20': [['Pull-ups', 45, 5]] }))
    expect(e.measure).toBe('added')
    // 150 x (1 + 10/30) - 150 = 50; 195 x (1 + 5/30) - 150 = 77.5
    expect(e.points.map(p => p.value)).toEqual([50, 77.5])
    expect(e.bestReps).toMatchObject({ reps: 10 })
    expect(e.heaviest).toMatchObject({ weight: 45 })
  })

  it('groups spelling variants of one exercise under its most used name', () => {
    const all = exerciseProgress(rows({ '2026-12-01': [['Push-ups', null, 20], ['Push-ups', null, 18]], '2026-12-20': [['Push Up', null, 25]] }), TODAY)
    expect(all).toHaveLength(1)
    expect(all[0]).toMatchObject({ name: 'Push-ups', sessionCount: 2, best: { value: 25 } })
  })

  it('compares the last 8 weeks with the 8 before, and is null without training', () => {
    const e = one(rows({ '2026-10-01': [['Squat', 200, 1]], '2026-12-20': [['Squat', 210, 1]] }))
    expect(e.recent).toBeCloseTo(217, 0)
    expect(e.previous).toBeCloseTo(206.7, 0)
    expect(one(rows({ '2026-01-01': [['Squat', 200, 1]] })).recent).toBeNull()
  })

  it('keeps an imported record as the best and as the bar to beat', () => {
    const r = rows({ '2026-12-01': [['Squat', 250, 1]], '2026-12-20': [['Squat', 260, 1]] },
      { seededPrs: [{ exerciseName: 'Squat', kind: 'e1rm', value: 365, weight: 365, reps: 1, date: '2024-11-26' }] })
    expect(one(r).best).toMatchObject({ date: '2024-11-26', sessionId: '' })
    expect(recordsBySession(exerciseProgress(r, TODAY)).size).toBe(0)
  })

  it('draws the trend through light days: the best of the 8 weeks up to each session', () => {
    const e = one(rows({ '2026-06-01': [['Squat', 300, 1]], '2026-06-04': [['Squat', 200, 1]], '2026-06-20': [['Squat', 310, 1]], '2026-10-01': [['Squat', 240, 1]] }))
    expect(e.trend).toEqual([310, 310, 320.3, 248])
  })

  it('counts a record only when it beats an earlier session', () => {
    const r = rows({ '2026-12-01': [['Squat', 250, 1]], '2026-12-10': [['Squat', 250, 1]], '2026-12-20': [['Squat', 260, 1]] })
    const out = recordsBySession(exerciseProgress(r, TODAY))
    expect([...out.keys()]).toEqual(['s2026-12-20'])
    expect(out.get('s2026-12-20')![0]).toMatchObject({ name: 'Squat', previous: 258.3 })
  })

  it('ignores future sessions and sets with nothing in them', () => {
    expect(exerciseProgress(rows({ '2027-01-05': [['Squat', 250, 1]], '2026-12-20': [['Bench Press', 100, 0]] }), TODAY)).toEqual([])
  })

  it('lists the heaviest weight moved for at least n reps', () => {
    expect(one(rows({ '2026-12-20': [['Squat', 300, 1], ['Squat', 250, 6]] })).repMaxes.map(m => [m.reps, m.weight])).toEqual([[1, 300], [3, 250], [5, 250]])
  })

  it('picks the most trained variant of each main lift, in a fixed order', () => {
    const all = exerciseProgress(rows({ '2026-12-20': [['Pull-ups', null, 5], ['Bench Press', 100, 5], ['Squat', 200, 5]] }), TODAY)
    expect(mainLifts(all).map(e => e.name)).toEqual(['Squat', 'Bench Press', 'Pull-ups'])
  })
})

describe('body weight and weekly volume', () => {
  it('uses the latest body weight known on a date', () => {
    const s = bodyWeightSeries({ sessions: [{ id: 'a', date: '2026-01-10', discipline: 'strength', bodyWeight: 160 }, { id: 'b', date: '2026-02-10', discipline: 'climbing', bodyWeight: 155 }, { id: 'c', date: '2026-02-11', discipline: 'climbing', bodyWeight: 15 }], checkins: [] }, TODAY)
    expect(s).toHaveLength(2) // 15 lb is a typo
    expect([bodyWeightAt(s, '2026-01-01'), bodyWeightAt(s, '2026-02-09'), bodyWeightAt(s, '2026-03-01')]).toEqual([160, 160, 155])
  })

  it('averages working sets per muscle over 4 weeks, next to the 4 before', () => {
    const sets = Array.from({ length: 8 }, () => ['Bench Press', 100, 5] as Set)
    const v = weeklySetsByGroup(rows({ '2026-12-20': [...sets, ['Bench Press', 45, 10, null, true]], '2026-11-20': sets.slice(0, 4) }), TODAY)
    expect(v.find(g => g.group === 'Chest')).toEqual({ group: 'Chest', perWeek: 2, previousPerWeek: 1 })
    expect(v.find(g => g.group === 'Core')?.perWeek).toBe(0)
  })

  it('groups real exercise names by main muscle (pinned: achievements count them too)', () => {
    const by: Record<string, string[]> = {
      Chest: ['Bench Press', 'Incline Bench Press', 'Parallel Bar Dips', 'Push-ups', 'Machine Chest Press', 'Cable Crossover', 'Incline Dumbbell Press'],
      Back: ['Pull-ups', 'Chin-ups', 'Chest-Supported Row', 'Seated Cable Rows', 'Machine Plate Loaded Pulldown', 'Front Lever Progression', 'Scapular Pull-ups'],
      Shoulders: ['Overhead Press', 'Face Pulls', 'External Rotation', 'Machine Rear Deltoid Row', 'Dumbbell Lateral Raise', 'Shoulder Press'],
      Arms: ['Ez-bar Curl', 'Dumbbell Hammer Curl', 'Machine Tricep Pushdown', 'Close-Grip Bench Press'],
      Legs: ['Squat', 'Barbell Deadlift', 'Barbell Romanian Deadlift', '45° Leg Press', 'Machine Seated Leg Curl', 'Leg Extension', 'Standing Calf Raise', 'Back Extension', 'Good Morning'],
      Core: ['Hanging Leg Raises', 'Toe to Bars', 'Cable Crunch', 'Ab Crunch Machine', 'Hand Plank', 'Long Lever Forearm Plank', 'Situp', 'Hanging Oblique Knee Raise', 'Kettlebell Russian Twist'],
      Forearms: ['Barbell Wrist Curl', 'Dumbbell Wrist Extension', 'Dead Hang', 'Max Hang 20mm', 'Cable forearm curl'],
      Unknown: ['Mystery Move'],
    }
    for (const [group, names] of Object.entries(by)) for (const n of names) expect(muscleGroupFor(n), n).toBe(group)
  })
})

describe('strengthStanding', () => {
  it('says how far a lift is towards the next level', () => {
    expect(strengthStanding(262.5, 150, 'Squat')).toMatchObject({ level: 'Intermediate', nextLevel: 'Advanced', nextWeight: 300, fraction: 0.5 })
    expect(strengthStanding(500, 150, 'Squat')).toMatchObject({ level: 'Elite', nextLevel: null, fraction: 1 })
    expect(strengthStanding(50, 100, 'Bench Press')?.fraction).toBe(0)
  })
})

describe('climbing over time', () => {
  const c = (date: string, grade: string, count: number, attempts = count): ClimbRow => ({ date, grade, count, attempts, repeatCount: null, repeatAttempts: null })
  const log = [c('2026-09-25', 'V5', 1, 6), c('2026-06-01', 'V4', 3), c('2026-12-10', 'V5', 2, 5), c('2026-12-10', 'V4', 4), c('2026-12-11', 'V6', 0, 9)]
  it('keeps the first send of each grade; tries without a send are not a milestone', () => {
    expect(gradeMilestones(log, TODAY)).toEqual([{ grade: 5, firstSent: '2026-09-25', sends: 3 }, { grade: 4, firstSent: '2026-06-01', sends: 7 }])
  })
  it('counts sends at the top two grades per month, empty months included', () => {
    const h = hardSendsByMonth(log, TODAY)!
    expect(h.grade).toBe(5)
    expect(h.months.map(m => m.month)).toEqual(['2026-06', '2026-07', '2026-08', '2026-09', '2026-10', '2026-11', '2026-12'])
    expect(h.months.at(-1)).toEqual({ month: '2026-12', top: 2, second: 4, sessions: 2 })
    expect(hardSendsByMonth([], TODAY)).toBeNull()
  })
})
