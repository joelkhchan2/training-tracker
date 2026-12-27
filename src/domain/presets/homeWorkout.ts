import type { DraftExerciseKind } from '../programDraft'
import { exerciseKey } from '../exerciseProgress'

/** `sessions.session_type` for a home session, and the label History shows for it. */
export const HOME_WORKOUT_SESSION_TYPE = 'Home workout'
/** The session that holds the sets added one at a time with "Quick set": one per day. */
export const QUICK_SETS_SESSION_TYPE = 'Quick sets'

/** One exercise of the home list: work without added weight, `sets` empty sets to start. */
export interface HomeWorkoutItem {
  exerciseName: string
  kind: DraftExerciseKind
  sets: number
  /** Counted in seconds held instead of reps. */
  timed?: boolean
}

export const HOME_MAX_SETS = 10
export const HOME_MAX_EXERCISES = 30

/** The list a new user starts with. Each user edits their own copy on the home workout screen
 *  (`Prefs.homeWorkout`, synced), so changing a routine never needs a change here. Names match
 *  existing global catalog rows, so the save path resolves them to the same exercise ids (and
 *  history) instead of minting new ones. */
export const HOME_WORKOUT: readonly HomeWorkoutItem[] = [
  { exerciseName: 'Push-ups', kind: 'bodyweight', sets: 3 },
  { exerciseName: 'Chin-ups', kind: 'bodyweight', sets: 3 },
  { exerciseName: 'Toe to Bars', kind: 'bodyweight', sets: 3 },
  // Knees to alternating sides; log total reps per set (both sides).
  { exerciseName: 'Hanging Oblique Knee Raise', kind: 'bodyweight', sets: 3 },
]

/** A stored list made safe to use: bad entries and repeats are dropped, set counts kept in range.
 *  Anything that is not a list means "never edited" and gives the starter list. */
export function cleanHomeWorkout(value: unknown): HomeWorkoutItem[] {
  if (!Array.isArray(value)) return HOME_WORKOUT.map((item) => ({ ...item }))
  const seen = new Set<string>()
  const out: HomeWorkoutItem[] = []
  for (const raw of value as Partial<HomeWorkoutItem>[]) {
    const exerciseName = typeof raw?.exerciseName === 'string' ? raw.exerciseName.trim() : ''
    const key = exerciseName && exerciseKey(exerciseName)
    if (!key || seen.has(key) || out.length >= HOME_MAX_EXERCISES) continue
    seen.add(key)
    const sets = Number.isFinite(raw.sets) ? Math.min(HOME_MAX_SETS, Math.max(1, Math.round(raw.sets!))) : 3
    out.push({ exerciseName, kind: 'bodyweight', sets, ...(raw.timed === true ? { timed: true } : {}) })
  }
  return out
}

/** One exercise of the workout being logged. `reps[i]` is set i's count (seconds when `timed`);
 *  0 = not done yet. */
export interface HomeDraftExercise {
  exerciseName: string
  kind: DraftExerciseKind
  reps: number[]
  timed?: boolean
  /** Sets the list asked for when this was last matched to it, so sets added by hand are kept. */
  planned?: number
  /** Taken off the list with sets already logged: kept until they are saved. */
  offList?: boolean
}

/** Brings a workout in progress in line with the list without losing a logged set: list order, new
 *  exercises blank, and an exercise no longer on the list stays at the end while it has sets. */
export function matchHomeDraft(list: readonly HomeWorkoutItem[], draft: readonly HomeDraftExercise[]): HomeDraftExercise[] {
  const same = (item: HomeWorkoutItem, ex: HomeDraftExercise) => exerciseKey(item.exerciseName) === exerciseKey(ex.exerciseName) && !!item.timed === !!ex.timed
  const onList = list.map((item): HomeDraftExercise => {
    const old = draft.find((ex) => same(item, ex))
    let reps = old ? [...old.reps] : []
    if (old?.planned !== item.sets) {
      while (reps.length > item.sets && reps[reps.length - 1] === 0) reps = reps.slice(0, -1)
      while (reps.length < item.sets) reps.push(0)
    }
    return { exerciseName: item.exerciseName, kind: item.kind, reps, planned: item.sets, ...(item.timed ? { timed: true } : {}) }
  })
  const left = draft.filter((ex) => ex.reps.some((r) => r > 0) && !list.some((item) => same(item, ex))).map((ex) => ({ ...ex, offList: true }))
  return [...onList, ...left]
}
