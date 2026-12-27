import { describe, expect, it } from 'vitest'
import { planDayAdvance, programDayOf } from './programDay'
import type { ActiveWorkoutBundle } from './queries'

const bundle = (dayIndex: number) => ({
  program: { name: 'Mixed', discipline: 'mixed', days: [{ name: 'Gym', exercises: [] }, { name: 'Climb', discipline: 'climbing', exercises: [] }], progressionRule: { type: 'cycle_tm_bump', bumps: { squat: 10 } } },
  cursor: { dayIndex, week: 1, cycle: 1 }, trainingMaxes: { squat: 300 },
}) as unknown as ActiveWorkoutBundle

describe('program day matching', () => {
  it('matches the current day by discipline; a day without one is a strength day', () => {
    expect(programDayOf(bundle(1), 'climbing')?.name).toBe('Climb')
    expect(programDayOf(bundle(0), 'climbing')).toBeNull()
    expect(programDayOf(bundle(0), 'strength')?.name).toBe('Gym')
    expect(programDayOf(null, 'cardio')).toBeNull()
  })
  it('plans the move to the next day, with the training-max bump at the end of a cycle', () => {
    expect(planDayAdvance(bundle(1), 'climbing')).toEqual({
      nextCursor: { dayIndex: 0, week: 1, cycle: 2 }, lastAdvanceKey: '2-1-0', trainingMaxUpdates: [{ key: 'squat', value: 310, prev_value: 300 }],
    })
    expect(planDayAdvance(bundle(0), 'climbing')).toBeUndefined()
  })
})
