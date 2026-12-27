import { describe, expect, it } from 'vitest'
import { cleanHomeWorkout, HOME_WORKOUT, matchHomeDraft, type HomeWorkoutItem } from './homeWorkout'

const item = (exerciseName: string, sets = 3, timed = false): HomeWorkoutItem => ({ exerciseName, kind: 'bodyweight', sets, ...(timed ? { timed } : {}) })

describe('cleanHomeWorkout', () => {
  it('starts from the starter list, and keeps an emptied one empty', () => {
    expect(cleanHomeWorkout(undefined)).toEqual(HOME_WORKOUT)
    expect(cleanHomeWorkout('x')).toEqual(HOME_WORKOUT)
    expect(cleanHomeWorkout([])).toEqual([])
  })
  it('drops bad entries and repeats, and keeps set counts in range', () => {
    expect(cleanHomeWorkout([null, 3, {}, { exerciseName: ' ' }, { exerciseName: ' Dips ', sets: 99 }, { exerciseName: 'dips' }, { exerciseName: 'Plank', sets: NaN, timed: true }, { exerciseName: 'L-sit', sets: 0, timed: 'yes' }]))
      .toEqual([item('Dips', 10), item('Plank', 3, true), item('L-sit', 1)])
  })
})

describe('matchHomeDraft', () => {
  const start = matchHomeDraft([item('Push-ups'), item('Dips')], [])
  it('keeps logged sets and sets added by hand', () => {
    const draft = [{ ...start[0], reps: [20, 0, 0, 0] }, start[1]]
    expect(matchHomeDraft([item('Dips'), item('Push-ups')], draft).map((e) => e.reps)).toEqual([[0, 0, 0], [20, 0, 0, 0]])
  })
  it('follows a changed set count without dropping a logged set', () => {
    const draft = [{ ...start[0], reps: [20, 0, 15] }, start[1]]
    expect(matchHomeDraft([item('Push-ups', 1), item('Dips', 1)], draft).map((e) => e.reps)).toEqual([[20, 0, 15], [0]])
  })
  it('never turns logged reps into seconds, and undoes cleanly', () => {
    const draft = [{ ...start[0], reps: [20, 0, 0] }]
    const switched = matchHomeDraft([item('Push-ups', 3, true)], draft)
    expect(switched).toMatchObject([{ timed: true, reps: [0, 0, 0] }, { offList: true, reps: [20, 0, 0] }])
    expect(matchHomeDraft([item('Push-ups')], switched)).toEqual(draft)
  })
  it('gives the same result when run again', () => {
    const once = matchHomeDraft([item('Dips')], [{ ...start[0], reps: [5, 0, 0] }])
    expect(matchHomeDraft([item('Dips')], once)).toEqual(once)
  })
})
