import { HOME_WORKOUT_SESSION_TYPE } from '../../domain'
import { useSessionStore } from '../workout/sessionStore'
import { useHomeWorkoutDraft } from './homeWorkoutDraftStore'
import type { HomeDraftExercise } from './homeWorkoutDraftStore'

/** One-time move for a home workout started before it had its own screen: such a session lived
 *  in the shared strength session store (so it showed on the climbing and gym screens). Its
 *  entered reps move into the home draft, then the shared store is cleared. Reps are appended
 *  per exercise, so nothing already in the home draft is overwritten. No-op otherwise; safe to
 *  call on every app start. */
export function migrateLegacyHomeSession(): void {
  const session = useSessionStore.getState()
  if (session.status !== 'active' || !session.adhoc || session.sessionType !== HOME_WORKOUT_SESSION_TYPE) return

  const draft = useHomeWorkoutDraft.getState()
  const exercises: HomeDraftExercise[] = draft.exercises.map((ex) => ({ ...ex, reps: [...ex.reps] }))
  for (const ex of session.exercises) {
    const reps = ex.sets.map((s) => s.reps ?? 0).filter((r) => r > 0)
    if (reps.length === 0) continue
    const target = exercises.find((e) => e.exerciseName === ex.exerciseName)
    if (target) {
      // Fill empty slots first, then add sets for the rest.
      for (const r of reps) {
        const empty = target.reps.indexOf(0)
        if (empty >= 0) target.reps[empty] = r
        else target.reps.push(r)
      }
    } else {
      exercises.push({ exerciseName: ex.exerciseName, kind: ex.kind, reps })
    }
  }
  useHomeWorkoutDraft.setState({
    exercises,
    notes: draft.notes || session.notes,
  })
  session.reset()
}
