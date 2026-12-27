import type { Program, Cursor, TrainingMaxes, PrescribedExercise, PrescribedSet, DayDiscipline, ProgramDiscipline } from './types'

export function r5(n: number): number { return Math.round(n / 5) * 5 }

export function programWeekCount(program: Program): number {
  let weeks = 1
  if (!Array.isArray(program.days)) return weeks
  for (const day of program.days) {
    if (!Array.isArray(day.exercises)) continue
    for (const ex of day.exercises) {
      // `scheme` is jsonb; a malformed row can have a non-array `weeks`. Guard so a bad
      // row can't turn the count into NaN (which would break advanceCursor's week math).
      if (ex.scheme.type === 'percentage' && Array.isArray(ex.scheme.weeks)) {
        weeks = Math.max(weeks, ex.scheme.weeks.length)
      }
    }
  }
  return weeks
}

/** A program's overall discipline: the single shared day discipline (absent = strength),
 *  or 'mixed' when its days carry more than one. Empty day list derives to 'strength'. */
export function deriveProgramDiscipline(days: { discipline?: DayDiscipline }[]): ProgramDiscipline {
  const set = new Set<DayDiscipline>(days.map(d => d.discipline ?? 'strength'))
  if (set.size <= 1) return [...set][0] ?? 'strength'
  return 'mixed'
}

export function advanceCursor(program: Program, cursor: Cursor): { cursor: Cursor; cycleComplete: boolean } {
  const dayCount = program.days.length
  const weekCount = programWeekCount(program)
  let { dayIndex, week, cycle } = cursor
  dayIndex += 1
  if (dayIndex >= dayCount) {
    dayIndex = 0
    week += 1
    if (week > weekCount) { week = 1; cycle += 1; return { cursor: { dayIndex, week, cycle }, cycleComplete: true } }
  }
  return { cursor: { dayIndex, week, cycle }, cycleComplete: false }
}

/** True when completing the day at `cursor` should trigger the program's training-max bump.
 *
 *  A bump is only ever due on the LAST day of a week (the day whose advance wraps the day index).
 *  Which weeks count is the rule's choice: a `cycle_tm_bump` with a non-empty `bumpAfterWeeks`
 *  bumps after exactly those weeks; every other rule (and `cycle_tm_bump` without the list)
 *  bumps at cycle end, i.e. the same moment `advanceCursor` reports `cycleComplete`. Pure and
 *  independent of the discipline of the day being completed: a climbing or cardio day, or a
 *  skipped day, completes a week/cycle just as a strength day does. */
export function isTmBumpDue(program: Program, cursor: Cursor): boolean {
  const dayCount = Array.isArray(program.days) ? program.days.length : 0
  if (cursor.dayIndex + 1 < dayCount) return false
  const rule = program.progressionRule
  if (rule?.type === 'cycle_tm_bump' && Array.isArray(rule.bumpAfterWeeks)) {
    const weeks = rule.bumpAfterWeeks.filter(w => Number.isInteger(w) && w >= 1)
    if (weeks.length > 0) return weeks.includes(cursor.week)
  }
  return cursor.week >= programWeekCount(program)
}

export function applyProgression(program: Program, maxes: TrainingMaxes): TrainingMaxes {
  const rule = program.progressionRule
  if (!rule) return { ...maxes }
  const out: TrainingMaxes = { ...maxes }
  if (rule.type === 'cycle_tm_bump') {
    for (const [k, inc] of Object.entries(rule.bumps)) out[k] = (out[k] ?? 0) + inc
  } else if (rule.type === 'linear') {
    for (const k of Object.keys(out)) out[k] = out[k] + rule.add
  }
  return out
}

export function getPrescription(
  program: Program,
  cursor: Cursor,
  maxes: TrainingMaxes,
  workingWeights?: Record<string, number>,
): PrescribedExercise[] {
  if (!Array.isArray(program.days)) return []
  const day = program.days[cursor.dayIndex]
  if (!day || !Array.isArray(day.exercises)) return []
  // A climbing/cardio day is a marker — it prescribes nothing structured. Guard here so a
  // day that somehow carries stray exercises still yields no prescription (absent = strength).
  if (day.discipline && day.discipline !== 'strength') return []
  // `scheme` is jsonb from the DB — a malformed/legacy row can have a non-array (or
  // missing) `sets`/`weeks`. Coerce to [] at every access so a bad row yields an empty
  // prescription instead of throwing and white-screening the workout screen.
  return day.exercises.map(ex => {
    let sets: PrescribedSet[]
    if (ex.scheme.type === 'percentage') {
      const tm = maxes[ex.scheme.tmKey] ?? 0
      const weeks = Array.isArray(ex.scheme.weeks) ? ex.scheme.weeks : []
      const wk = weeks[Math.min(cursor.week, weeks.length) - 1] ?? { sets: [] }
      const wkSets = Array.isArray(wk.sets) ? wk.sets : []
      sets = wkSets.map(s => {
        const set: PrescribedSet = { weight: r5(tm * s.pct), reps: s.reps, isFsl: !!s.fsl }
        if (s.amrap) { set.isAmrap = true; set.targetReps = s.reps }
        if (typeof s.rir === 'number') set.rir = s.rir
        return set
      })
    } else if (ex.scheme.type === 'fixed') {
      const fixedSets = Array.isArray(ex.scheme.sets) ? ex.scheme.sets : []
      sets = fixedSets.map(s => ({ weight: s.weight, reps: s.reps }))
    } else if (ex.scheme.type === 'timed') {
      // A timed scheme has no weight/reps concept at all — every set is just a
      // prescribed hold duration. `reps` is intentionally omitted (undefined), not
      // faked as 0, matching PrescribedSet's null-pattern convention.
      const timedSets = Array.isArray(ex.scheme.sets) ? ex.scheme.sets : []
      sets = timedSets.map(s => ({ durationSeconds: s.seconds }))
    } else {
      // 'linear' scheme (the remaining catch-all): weight comes from the per-exercise
      // working weight (progressed externally via applyLinearProgression), keyed by
      // ex.tmKey if present else exerciseName.
      const key = ex.tmKey ?? ex.exerciseName
      const weight = workingWeights?.[key] ?? 0
      const linearSets = Array.isArray(ex.scheme.sets) ? ex.scheme.sets : []
      sets = linearSets.map(s => {
        const set: PrescribedSet = { weight, reps: s.reps }
        if (s.amrap) { set.isAmrap = true; set.targetReps = s.targetReps ?? s.reps }
        return set
      })
    }
    const note = [ex.scheme.tempo ? `Tempo: ${ex.scheme.tempo}.` : null, ex.scheme.note].filter(Boolean).join(' ')
    return { exerciseName: ex.exerciseName, tmKey: ex.tmKey, sets, ...(note ? { note } : {}) }
  })
}
