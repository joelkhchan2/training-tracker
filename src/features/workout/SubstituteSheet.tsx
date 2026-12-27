import { useState } from 'react'
import type { PickedExercise } from '../programs/ExercisePicker'
import { ExercisePickerSheet } from './ExercisePickerSheet'

export interface SubstituteSheetProps {
  currentExerciseId: string | null
  currentName: string
  /** True when the exercise being replaced is a real slot on today's program day, so the
   *  "change in my program" option can write the swap back. False for adhoc/added exercises
   *  (no program slot to repoint) — the checkbox is hidden entirely. */
  canPersist: boolean
  onPick: (pick: PickedExercise, makePermanent: boolean) => void
  onClose: () => void
}

/** Replace-an-exercise sheet: the picker led by stand-ins for the current exercise.
 *
 *  When `canPersist`, an opt-in checkbox lets the pick also repoint the underlying
 *  `program_exercises` slot (via `onPick`'s `makePermanent` flag) so the substitution
 *  sticks for future workouts — otherwise the swap is session-only. */
export function SubstituteSheet({ currentExerciseId, currentName, canPersist, onPick, onClose }: SubstituteSheetProps) {
  const [makePermanent, setMakePermanent] = useState(false)
  return (
    <ExercisePickerSheet onPick={pick => onPick(pick, makePermanent)} onClose={onClose} similarTo={{ id: currentExerciseId, name: currentName }}>
      {canPersist ? (
        <label className="flex items-start gap-2 rounded-xl border border-border bg-bg p-3 text-sm text-text">
          <input type="checkbox" className="mt-0.5" checked={makePermanent} onChange={(e) => setMakePermanent(e.target.checked)} />
          <span>
            Change in my program too
            <span className="block text-xs text-muted">Applies to future workouts, not just today.</span>
          </span>
        </label>
      ) : null}
    </ExercisePickerSheet>
  )
}
