import { describe, it, expect } from 'vitest'
import { r5, programWeekCount, advanceCursor, applyProgression, getPrescription, isTmBumpDue } from './programEngine'
import type { LinearProgressionConfig, Program, Scheme } from './types'
import { fiveThreeOne } from './presets/fiveThreeOne'

// Shared fixture: the `linear` Scheme variant requires a `progression` config
// (it lives on the scheme so it round-trips through the jsonb `scheme` column —
// see buildActivationRows/buildDomainProgram). These getPrescription tests don't
// exercise progression logic themselves, so a single fixture config suffices.
const LINEAR_CONFIG: LinearProgressionConfig = { increment: 5, deloadPercent: 0.1, failsBeforeDeload: 3 }

// Minimal 2-day, 4-week percentage program (structure only; sets filled in Task 4 tests)
const P4: Program = {
  name: 'test', discipline: 'strength',
  progressionRule: { type: 'cycle_tm_bump', bumps: { squat: 10, benchPress: 5 } },
  days: [
    { name: 'A', exercises: [{ exerciseName: 'Squat', tmKey: 'squat', order: 0,
      scheme: { type: 'percentage', tmKey: 'squat', weeks: [ {sets:[]},{sets:[]},{sets:[]},{sets:[]} ] } }] },
    { name: 'B', exercises: [{ exerciseName: 'Deadlift', tmKey: 'barbellDeadlift', order: 0,
      scheme: { type: 'percentage', tmKey: 'barbellDeadlift', weeks: [ {sets:[]},{sets:[]},{sets:[]},{sets:[]} ] } }] },
  ],
}

describe('r5', () => {
  it('rounds to nearest 5', () => { expect(r5(133)).toBe(135); expect(r5(137.5)).toBe(140); expect(r5(130)).toBe(130) })
})

describe('programWeekCount', () => {
  it('is the max weeks across percentage schemes', () => { expect(programWeekCount(P4)).toBe(4) })
})

describe('advanceCursor', () => {
  it('advances day within a week', () => {
    expect(advanceCursor(P4, { dayIndex: 0, week: 1, cycle: 1 }))
      .toEqual({ cursor: { dayIndex: 1, week: 1, cycle: 1 }, cycleComplete: false })
  })
  it('wraps to next week after last day', () => {
    expect(advanceCursor(P4, { dayIndex: 1, week: 1, cycle: 1 }))
      .toEqual({ cursor: { dayIndex: 0, week: 2, cycle: 1 }, cycleComplete: false })
  })
  it('completes the cycle after last day of last week', () => {
    expect(advanceCursor(P4, { dayIndex: 1, week: 4, cycle: 1 }))
      .toEqual({ cursor: { dayIndex: 0, week: 1, cycle: 2 }, cycleComplete: true })
  })
})

describe('applyProgression', () => {
  it('cycle_tm_bump adds per-lift increments', () => {
    expect(applyProgression(P4, { squat: 200, benchPress: 150 }))
      .toEqual({ squat: 210, benchPress: 155 })
  })
  it('linear adds a flat amount to every max', () => {
    const lin: Program = { ...P4, progressionRule: { type: 'linear', add: 5, unit: 'lbs', on: 'session' } }
    expect(applyProgression(lin, { squat: 200, benchPress: 150 })).toEqual({ squat: 205, benchPress: 155 })
  })
  it('no rule returns maxes unchanged', () => {
    const none: Program = { ...P4, progressionRule: undefined }
    expect(applyProgression(none, { squat: 200 })).toEqual({ squat: 200 })
  })
})

describe('getPrescription (5/3/1 preset)', () => {
  const maxes = { squat: 200, benchPress: 200, barbellDeadlift: 200, overheadPress: 200 }

  it('week 1, day A squat = 3 working + 3 FSL, FSL reps are 5', () => {
    const day = getPrescription(fiveThreeOne, { dayIndex: 0, week: 1, cycle: 1 }, maxes)
    const squat = day.find(e => e.exerciseName === 'Squat')!
    expect(squat.sets).toEqual([
      { weight: 130, reps: 5, isFsl: false },
      { weight: 150, reps: 5, isFsl: false },
      { weight: 170, reps: 5, isFsl: false },
      { weight: 130, reps: 5, isFsl: true },
      { weight: 130, reps: 5, isFsl: true },
      { weight: 130, reps: 5, isFsl: true },
    ])
  })

  it('week 1, day B deadlift = 3 working + 2 FSL (5 sets total)', () => {
    const day = getPrescription(fiveThreeOne, { dayIndex: 1, week: 1, cycle: 1 }, maxes)
    const dl = day.find(e => e.exerciseName === 'Barbell Deadlift')!
    expect(dl.sets.filter(s => s.isFsl).length).toBe(2)
    expect(dl.sets.length).toBe(5)
  })

  it('week 4 (deload) squat = 3 working sets, no FSL', () => {
    const day = getPrescription(fiveThreeOne, { dayIndex: 0, week: 4, cycle: 1 }, maxes)
    const squat = day.find(e => e.exerciseName === 'Squat')!
    expect(squat.sets).toEqual([
      { weight: 80, reps: 5, isFsl: false },
      { weight: 100, reps: 5, isFsl: false },
      { weight: 120, reps: 5, isFsl: false },
    ])
  })

  it('fixed-scheme accessory has no weight prescribed', () => {
    const day = getPrescription(fiveThreeOne, { dayIndex: 0, week: 1, cycle: 1 }, maxes)
    const acc = day.find(e => e.exerciseName === 'Pull-ups')!
    expect(acc.sets.every(s => s.weight === undefined)).toBe(true)
    expect(acc.sets.length).toBe(3)
  })

  it('accessory reps match the source Config.js SESSION_TEMPLATES defaultReps', () => {
    const dayA = getPrescription(fiveThreeOne, { dayIndex: 0, week: 1, cycle: 1 }, maxes)
    const dayB = getPrescription(fiveThreeOne, { dayIndex: 1, week: 1, cycle: 1 }, maxes)

    const pullUps = dayA.find(e => e.exerciseName === 'Pull-ups')!
    expect(pullUps.sets.every(s => s.reps === 5)).toBe(true)

    const row = dayA.find(e => e.exerciseName === 'Chest-Supported Row')!
    expect(row.sets.every(s => s.reps === 8)).toBe(true)

    const facePulls = dayA.find(e => e.exerciseName === 'Face Pulls')!
    expect(facePulls.sets.every(s => s.reps === 15)).toBe(true)

    const squatAcc = dayB.find(e => e.exerciseName === 'Squat')!
    expect(squatAcc.sets.every(s => s.reps === 8)).toBe(true)

    const legRaises = dayB.find(e => e.exerciseName === 'Hanging Leg Raises')!
    expect(legRaises.sets.every(s => s.reps === 10)).toBe(true)

    const externalRotation = dayB.find(e => e.exerciseName === 'External Rotation')!
    expect(externalRotation.sets.every(s => s.reps === 15)).toBe(true)
  })

  it('week 5 (past program length) clamps to week 4 deload — squat 3 working sets, no FSL', () => {
    const day = getPrescription(fiveThreeOne, { dayIndex: 0, week: 5, cycle: 1 }, maxes)
    const squat = day.find(e => e.exerciseName === 'Squat')!
    expect(squat.sets).toEqual([
      { weight: 80, reps: 5, isFsl: false },
      { weight: 100, reps: 5, isFsl: false },
      { weight: 120, reps: 5, isFsl: false },
    ])
  })

  it('empty maxes ({}) — percentage sets get weight 0 via r5(0)', () => {
    const day = getPrescription(fiveThreeOne, { dayIndex: 0, week: 1, cycle: 1 }, {})
    const squat = day.find(e => e.exerciseName === 'Squat')!
    expect(squat.sets.every(s => s.weight === 0)).toBe(true)
  })
})

describe('getPrescription (linear scheme)', () => {
  const linearProgram: Program = {
    name: 'linear-test', discipline: 'strength',
    days: [
      { name: 'A', exercises: [{ exerciseName: 'Squat', tmKey: 'squat', order: 0,
        scheme: { type: 'linear', sets: [{ reps: 5 }, { reps: 5 }, { reps: 5, amrap: true, targetReps: 5 }], progression: LINEAR_CONFIG } }] },
    ],
  }

  it('every set gets the working weight, and the amrap set carries isAmrap + targetReps', () => {
    const day = getPrescription(linearProgram, { dayIndex: 0, week: 1, cycle: 1 }, {}, { squat: 100 })
    const squat = day.find(e => e.exerciseName === 'Squat')!
    expect(squat.sets).toEqual([
      { weight: 100, reps: 5 },
      { weight: 100, reps: 5 },
      { weight: 100, reps: 5, isAmrap: true, targetReps: 5 },
    ])
  })

  it('falls back to weight 0 when the working weight is missing', () => {
    const day = getPrescription(linearProgram, { dayIndex: 0, week: 1, cycle: 1 }, {}, {})
    const squat = day.find(e => e.exerciseName === 'Squat')!
    expect(squat.sets.every(s => s.weight === 0)).toBe(true)
  })

  it('falls back to weight 0 when workingWeights is omitted entirely (back-compat call)', () => {
    const day = getPrescription(linearProgram, { dayIndex: 0, week: 1, cycle: 1 }, {})
    const squat = day.find(e => e.exerciseName === 'Squat')!
    expect(squat.sets.every(s => s.weight === 0)).toBe(true)
  })

  it('defaults targetReps to the set reps when amrap is true but targetReps is omitted', () => {
    const noTargetProgram: Program = {
      ...linearProgram,
      days: [{ name: 'A', exercises: [{ exerciseName: 'Squat', tmKey: 'squat', order: 0,
        scheme: { type: 'linear', sets: [{ reps: 5, amrap: true }], progression: LINEAR_CONFIG } }] }],
    }
    const day = getPrescription(noTargetProgram, { dayIndex: 0, week: 1, cycle: 1 }, {}, { squat: 100 })
    const squat = day.find(e => e.exerciseName === 'Squat')!
    expect(squat.sets).toEqual([{ weight: 100, reps: 5, isAmrap: true, targetReps: 5 }])
  })

  it('uses exerciseName as the workingWeights key when the exercise has no tmKey', () => {
    const noTmKeyProgram: Program = {
      ...linearProgram,
      days: [{ name: 'A', exercises: [{ exerciseName: 'Squat', order: 0,
        scheme: { type: 'linear', sets: [{ reps: 5 }], progression: LINEAR_CONFIG } }] }],
    }
    const day = getPrescription(noTmKeyProgram, { dayIndex: 0, week: 1, cycle: 1 }, {}, { Squat: 135 })
    const squat = day.find(e => e.exerciseName === 'Squat')!
    expect(squat.sets).toEqual([{ weight: 135, reps: 5 }])
  })
})

describe('getPrescription (timed scheme)', () => {
  const timedProgram: Program = {
    name: 'timed-test', discipline: 'strength',
    days: [
      { name: 'A', exercises: [{ exerciseName: 'Front Lever Progression', order: 0,
        scheme: { type: 'timed', sets: [{ seconds: 8 }, { seconds: 8 }, { seconds: 8 }, { seconds: 8 }] } }] },
    ],
  }

  it('produces a PrescribedSet per timed set with durationSeconds set and reps/weight omitted', () => {
    const day = getPrescription(timedProgram, { dayIndex: 0, week: 1, cycle: 1 }, {})
    const flp = day.find(e => e.exerciseName === 'Front Lever Progression')!
    expect(flp.sets).toEqual([
      { durationSeconds: 8 },
      { durationSeconds: 8 },
      { durationSeconds: 8 },
      { durationSeconds: 8 },
    ])
    expect(flp.sets.every(s => s.reps === undefined && s.weight === undefined)).toBe(true)
  })
})

describe('engine robustness to malformed jsonb data', () => {
  // `scheme` is a jsonb column, so a bad/legacy/hand-edited row can violate the TS
  // types at runtime. The engine must degrade to empty sets, never throw and crash
  // the workout/preview screens.
  const oneExerciseProgram = (scheme: unknown): Program => ({
    name: 'bad', discipline: 'strength',
    days: [{ name: 'A', exercises: [{ exerciseName: 'X', order: 0, scheme: scheme as Scheme }] }],
  })
  const cursor = { dayIndex: 0, week: 1, cycle: 1 }

  it('getPrescription: unknown scheme type with a non-array `sets` -> empty sets, no throw', () => {
    const out = getPrescription(oneExerciseProgram({ type: 'percentage_flat', sets: 4 }), cursor, {})
    expect(out[0].sets).toEqual([])
  })

  it('getPrescription: percentage scheme with a week whose `sets` is a non-array -> empty sets, no throw', () => {
    // weeks IS an array, but the selected week's `sets` is a number — the old code did
    // `wk.sets.map(...)` and threw here; this exercises the inner `Array.isArray(wk.sets)` guard.
    const out = getPrescription(oneExerciseProgram({ type: 'percentage', tmKey: 'squat', weeks: [{ sets: 4 }] }), cursor, { squat: 200 })
    expect(out[0].sets).toEqual([])
  })

  it('getPrescription: fixed scheme with a null `sets` -> empty sets, no throw', () => {
    const out = getPrescription(oneExerciseProgram({ type: 'fixed', sets: null }), cursor, {})
    expect(out[0].sets).toEqual([])
  })

  it('getPrescription: timed scheme with a non-array `sets` -> empty sets, no throw', () => {
    const out = getPrescription(oneExerciseProgram({ type: 'timed', sets: 4 }), cursor, {})
    expect(out[0].sets).toEqual([])
  })

  it('getPrescription: a day whose `exercises` is not an array -> [], no throw', () => {
    const p = { name: 'bad', discipline: 'strength', days: [{ name: 'A', exercises: null }] } as unknown as Program
    expect(getPrescription(p, cursor, {})).toEqual([])
  })

  it('programWeekCount: percentage scheme with a non-array `weeks` -> defaults to 1, no throw', () => {
    expect(programWeekCount(oneExerciseProgram({ type: 'percentage', tmKey: 'squat', weeks: 3 }))).toBe(1)
  })
})

import { deriveProgramDiscipline } from './programEngine'

describe('deriveProgramDiscipline', () => {
  it('returns the single discipline when all days share it', () => {
    expect(deriveProgramDiscipline([{ discipline: 'strength' }, { discipline: 'strength' }])).toBe('strength')
    expect(deriveProgramDiscipline([{ discipline: 'climbing' }])).toBe('climbing')
  })
  it('treats a missing discipline as strength', () => {
    expect(deriveProgramDiscipline([{}, { discipline: 'strength' }])).toBe('strength')
    expect(deriveProgramDiscipline([])).toBe('strength')
  })
  it('returns "mixed" when days differ', () => {
    expect(deriveProgramDiscipline([{ discipline: 'climbing' }, { discipline: 'strength' }])).toBe('mixed')
  })
})

describe('getPrescription non-strength guard', () => {
  const climbDay: Program = {
    name: 'mix', discipline: 'mixed',
    days: [{ name: 'Boulder', discipline: 'climbing', exercises: [] }],
  }
  it('returns [] for a climbing day', () => {
    expect(getPrescription(climbDay, { dayIndex: 0, week: 1, cycle: 1 }, {})).toEqual([])
  })
  it('returns [] for a climbing day even if it carries stray exercises', () => {
    const malformed: Program = {
      name: 'mix', discipline: 'mixed',
      days: [{ name: 'Boulder', discipline: 'climbing', exercises: [
        { exerciseName: 'Squat', order: 0, scheme: { type: 'fixed', sets: [{ reps: 5, weight: 100 }] } },
      ] }],
    }
    expect(getPrescription(malformed, { dayIndex: 0, week: 1, cycle: 1 }, {})).toEqual([])
  })
})

// A program whose cycle ends on a non-strength day (like a climbing + gym split): 3 days, `weeks`
// weeks long, with the given rule. Week count comes from the percentage scheme's `weeks` length.
function mixedProgram(weeks: number, rule: Program['progressionRule']): Program {
  return {
    name: 'mixed', discipline: 'mixed', progressionRule: rule,
    days: [
      { name: 'Gym', discipline: 'strength', exercises: [{ exerciseName: 'Squat', tmKey: 'squat', order: 0,
        scheme: { type: 'percentage', tmKey: 'squat', weeks: Array.from({ length: weeks }, () => ({ sets: [] })) } }] },
      { name: 'Climb', discipline: 'climbing', exercises: [] },
      { name: 'Climb 2', discipline: 'climbing', exercises: [] },
    ],
  }
}
const LAST_DAY = 2

describe('isTmBumpDue', () => {
  it('without bumpAfterWeeks, is due only on the last day of the final week (== cycleComplete)', () => {
    const p = mixedProgram(4, { type: 'cycle_tm_bump', bumps: { squat: 10 } })
    expect(isTmBumpDue(p, { dayIndex: LAST_DAY, week: 4, cycle: 1 })).toBe(true)
    expect(isTmBumpDue(p, { dayIndex: LAST_DAY, week: 3, cycle: 1 })).toBe(false)
    expect(isTmBumpDue(p, { dayIndex: 0, week: 4, cycle: 1 })).toBe(false)
    // Agrees with advanceCursor at every position of a full cycle.
    for (let week = 1; week <= 4; week++) for (let dayIndex = 0; dayIndex < 3; dayIndex++) {
      const cursor = { dayIndex, week, cycle: 1 }
      expect(isTmBumpDue(p, cursor)).toBe(advanceCursor(p, cursor).cycleComplete)
    }
  })

  it('with bumpAfterWeeks, is due on the last day of each listed week and nowhere else', () => {
    // 7-week cycle: two 3-week waves + a deload week; progress after each wave, not after the deload.
    const p = mixedProgram(7, { type: 'cycle_tm_bump', bumps: { squat: 10 }, bumpAfterWeeks: [3, 6] })
    const due = []
    for (let week = 1; week <= 7; week++) for (let dayIndex = 0; dayIndex < 3; dayIndex++) {
      if (isTmBumpDue(p, { dayIndex, week, cycle: 1 })) due.push(`${week}.${dayIndex}`)
    }
    expect(due).toEqual(['3.2', '6.2'])
    // The deload week completing the cycle does not bump.
    expect(advanceCursor(p, { dayIndex: LAST_DAY, week: 7, cycle: 1 }).cycleComplete).toBe(true)
    expect(isTmBumpDue(p, { dayIndex: LAST_DAY, week: 7, cycle: 1 })).toBe(false)
  })

  it('treats an empty or invalid bumpAfterWeeks as cycle end', () => {
    for (const bumpAfterWeeks of [[], [0, -1, 1.5], 'nope' as unknown as number[]]) {
      const p = mixedProgram(4, { type: 'cycle_tm_bump', bumps: { squat: 10 }, bumpAfterWeeks })
      expect(isTmBumpDue(p, { dayIndex: LAST_DAY, week: 4, cycle: 1 })).toBe(true)
      expect(isTmBumpDue(p, { dayIndex: LAST_DAY, week: 3, cycle: 1 })).toBe(false)
    }
  })

  it('never fires for a week beyond the cycle length', () => {
    const p = mixedProgram(3, { type: 'cycle_tm_bump', bumps: { squat: 10 }, bumpAfterWeeks: [9] })
    for (let week = 1; week <= 3; week++) expect(isTmBumpDue(p, { dayIndex: LAST_DAY, week, cycle: 1 })).toBe(false)
  })

  it('is independent of the rule type for non-cycle_tm_bump rules (cycle end)', () => {
    const p = mixedProgram(4, { type: 'linear', add: 5, unit: 'lbs', on: 'week' })
    expect(isTmBumpDue(p, { dayIndex: LAST_DAY, week: 4, cycle: 1 })).toBe(true)
    expect(isTmBumpDue(p, { dayIndex: LAST_DAY, week: 2, cycle: 1 })).toBe(false)
  })
})
