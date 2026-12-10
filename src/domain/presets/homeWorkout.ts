import type { DraftExerciseKind } from '../programDraft'

/** `sessions.session_type` for a home session, and the label History shows for it. */
export const HOME_WORKOUT_SESSION_TYPE = 'Home workout'

/** One exercise of the home template: reps-only bodyweight work, `sets` empty sets to start. */
export interface HomeWorkoutItem {
  exerciseName: string
  kind: DraftExerciseKind
  sets: number
}

/** The bands-and-pull-up-bar home session: off-program, logged as ordinary strength sets so
 *  it counts toward History, volume and PRs. Names match existing global catalog rows, so the
 *  save path resolves them to the same exercise ids (and history) instead of minting new ones.
 *  Logged on its own screen with its own draft, never the gym/climbing session, and untimed:
 *  sets can be spread across the day. */
export const HOME_WORKOUT: readonly HomeWorkoutItem[] = [
  { exerciseName: 'Push-ups', kind: 'bodyweight', sets: 3 },
  { exerciseName: 'Chin-ups', kind: 'bodyweight', sets: 3 },
  { exerciseName: 'Toe to Bars', kind: 'bodyweight', sets: 3 },
  // Knees to alternating sides; log total reps per set (both sides).
  { exerciseName: 'Hanging Oblique Knee Raise', kind: 'bodyweight', sets: 3 },
]
