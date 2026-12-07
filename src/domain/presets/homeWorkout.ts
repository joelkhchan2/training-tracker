import type { DraftExerciseKind } from '../programDraft'

/** `sessions.session_type` for a home session, and the label History shows for it. */
export const HOME_WORKOUT_SESSION_TYPE = 'Home workout'

/** One exercise of the home template. `exerciseType` uses the catalog vocabulary
 *  ('bodyweight' | 'timed') so the workout store can derive the logging input type with its
 *  existing `defaultInputType` — the domain layer can't import the store's types. */
export interface HomeWorkoutItem {
  exerciseName: string
  kind: DraftExerciseKind
  exerciseType: 'bodyweight' | 'timed'
  sets: number
}

/** The bands-and-pull-up-bar home session: off-program, logged as ordinary strength sets so
 *  it counts toward History, volume and PRs. Names match existing global catalog rows, so the
 *  save path resolves them to the same exercise ids (and history) instead of minting new ones.
 *  Every card can still be removed, swapped or extended mid-session. */
export const HOME_WORKOUT: readonly HomeWorkoutItem[] = [
  { exerciseName: 'Push-ups', kind: 'bodyweight', exerciseType: 'bodyweight', sets: 3 },
  { exerciseName: 'Chin-ups', kind: 'bodyweight', exerciseType: 'bodyweight', sets: 3 },
  { exerciseName: 'Hanging Leg Raises', kind: 'bodyweight', exerciseType: 'bodyweight', sets: 3 },
  // Two per side, logged as alternating sets (left, right, left, right).
  { exerciseName: 'Side Plank', kind: 'bodyweight', exerciseType: 'timed', sets: 4 },
  { exerciseName: 'Band Face Pull', kind: 'bodyweight', exerciseType: 'bodyweight', sets: 2 },
]
