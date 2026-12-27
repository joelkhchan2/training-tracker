import type { Cursor, Discipline } from '../domain'
import { buildSavePlan, planTrainingMaxBump, type TrainingMaxUpdate } from './mutations'
import type { ActiveWorkoutBundle } from './queries'

export interface DayAdvance { nextCursor: Cursor; lastAdvanceKey: string; trainingMaxUpdates: TrainingMaxUpdate[] }

/** The program's current day, when it is a day of this discipline: a climb logged from the + menu on
 *  a climbing day is that day's session, not an extra one. */
export function programDayOf(bundle: ActiveWorkoutBundle | null | undefined, discipline: Discipline) {
  const day = bundle?.program.days[bundle.cursor.dayIndex]
  return day && (day.discipline ?? 'strength') === discipline ? day : null
}

/** What a save must write to complete the program's current day; undefined when that day is not of
 *  this discipline (the cursor moved on), so the session is logged without advancing. */
export function planDayAdvance(bundle: ActiveWorkoutBundle | null | undefined, discipline: Discipline): DayAdvance | undefined {
  if (!bundle || !programDayOf(bundle, discipline)) return undefined
  const { program, cursor, trainingMaxes } = bundle
  const plan = buildSavePlan(program, cursor)
  return { nextCursor: plan.nextCursor, lastAdvanceKey: plan.lastAdvanceKey, trainingMaxUpdates: planTrainingMaxBump(program, cursor, trainingMaxes) }
}
