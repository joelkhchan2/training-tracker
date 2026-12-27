import type { ReactNode } from 'react'
import type { DetectedPR, LinearProgressionAction, PrType } from '../../domain'
import { formatWeight, round1, toDisplayWeight, type WeightUnit } from '../../domain'
import { Button } from '../../components/ui/Button'
import { usePrefs } from '../settings/usePrefs'

/** Post-save progression result for one linear-scheme lift, ready for display. Built by
 *  `WorkoutPage` from `useSaveWorkout`'s `progressionOutcomes` (exerciseName/action/nextWeight
 *  only) plus the pre-save working weight/fails it already had from the active-workout bundle,
 *  since the mutation result alone doesn't carry the "before" values needed to show a delta. */
export interface ProgressionOutcomeDisplay {
  exerciseName: string
  action: LinearProgressionAction
  previousWeight: number
  nextWeight: number
  /** Consecutive fails after this session, only known/shown for a 'hold'. */
  fails?: number
  failsBeforeDeload?: number
}

/** A cycle training-max bump for one lift (5/3/1 et al.), ready for display. Built by
 *  `WorkoutPage` from `useSaveWorkout`'s `trainingMaxUpdates` (tmKey/value/prev_value), with the
 *  tmKey resolved to its exercise name. Shown only when a cycle just completed. */
export interface TrainingMaxBumpDisplay {
  name: string
  previous: number
  next: number
}

export interface SummarySheetProps {
  tonnage: number
  setCount: number
  exerciseCount: number
  prs: DetectedPR[]
  progressionOutcomes?: ProgressionOutcomeDisplay[]
  trainingMaxBumps?: TrainingMaxBumpDisplay[]
  /** Names of exercises whose sets could NOT be resolved to a catalog exercise and were dropped
   *  from this save — a defense-in-depth guard for data corruption/network failure mid-resolve
   *  (see WorkoutPage's `droppedExerciseNames`). Should be rare-to-never; shown as a visible
   *  warning (not just a dev console.warn) so data loss is never silent. */
  droppedExerciseNames?: string[]
  /** What the session earned in the game, with its own buttons; replaces the plain Done button. */
  rewards?: ReactNode
  onClose: () => void
}

const PR_LABELS: Record<PrType, string> = {
  e1rm: 'e1RM',
  volume: 'volume',
  max_v_grade: 'max V-grade',
}

/** e.g. "New record: Squat e1RM 265 (was 250)", or without the "(was …)" clause
 *  when there was no prior record for that exercise/type. */
function formatPr(pr: DetectedPR, unit: WeightUnit): string {
  const label = PR_LABELS[pr.prType]
  // e1rm/volume are weights; max_v_grade is a climbing grade and must NOT be converted.
  const fmt = (v: number) => (pr.prType === 'max_v_grade' ? `${v}` : formatWeight(v, unit))
  const was = pr.oldValue != null ? ` (was ${fmt(pr.oldValue)})` : ''
  return `New record: ${pr.exerciseName} ${label} ${fmt(pr.newValue)}${was}`
}

/** e.g. "Squat 100 → 105 (+5)" for an increase, "Bench Press held (2/3 fails)" for a hold
 *  (or plain "held" when the fails count isn't known), "Deadlift deload → 90" for a deload. */
function formatProgressionOutcome(outcome: ProgressionOutcomeDisplay, unit: WeightUnit): string {
  const { exerciseName, action, previousWeight, nextWeight, fails, failsBeforeDeload } = outcome

  if (action === 'increase' || action === 'increase-double') {
    // Delta from the CONVERTED endpoints, not the raw lb inputs, so it matches what is displayed.
    const delta = round1(toDisplayWeight(nextWeight, unit) - toDisplayWeight(previousWeight, unit))
    const sign = delta >= 0 ? '+' : ''
    return `${exerciseName} ${formatWeight(previousWeight, unit)} → ${formatWeight(nextWeight, unit)} (${sign}${delta})`
  }
  if (action === 'deload') {
    return `${exerciseName} deload → ${formatWeight(nextWeight, unit)}`
  }
  const failsPart = fails != null && failsBeforeDeload != null ? ` (${fails}/${failsBeforeDeload} fails)` : ''
  return `${exerciseName} held${failsPart}`
}

/** Post-save confirmation: total tonnage, set/exercise counts, any newly detected PRs, and
 *  each linear-progression lift's outcome for next time. Sits above the page as a bottom
 *  sheet on mobile, a centered dialog on larger screens. Closing resets the session. */
export function SummarySheet({
  tonnage,
  setCount,
  exerciseCount,
  prs,
  progressionOutcomes = [],
  trainingMaxBumps = [],
  droppedExerciseNames = [],
  rewards,
  onClose,
}: SummarySheetProps) {
  const unit = usePrefs((s) => s.weightUnit)
  // An "increase" that changes nothing (a bodyweight lift with no load to add) is noise.
  const shownOutcomes = progressionOutcomes.filter((o) => !(o.action.startsWith('increase') && o.nextWeight === o.previousWeight))
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Workout summary"
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 sm:items-center"
    >
      <div
        className="max-h-[94dvh] w-full max-w-md space-y-4 overflow-y-auto rounded-t-2xl border border-border bg-surface p-6 sm:rounded-2xl"
        style={{ paddingBottom: 'calc(env(safe-area-inset-bottom) + 1.5rem)' }}
      >
        <h2 className="text-xl font-semibold text-text">Workout complete</h2>

        {droppedExerciseNames.length > 0 ? (
          <div role="alert" className="space-y-1 rounded-xl border border-danger bg-danger/10 p-3">
            <p className="text-sm font-semibold text-danger">
              {droppedExerciseNames.length === 1
                ? "Couldn't save 1 exercise"
                : `Couldn't save ${droppedExerciseNames.length} exercises`}
            </p>
            <p className="text-sm text-danger">
              {droppedExerciseNames.join(', ')} — the rest of this workout saved, but these sets were lost. Please re-log them.
            </p>
          </div>
        ) : null}

        <div className="grid grid-cols-3 gap-3 text-center">
          <div className="rounded-xl border border-border bg-bg p-3">
            <div className="text-lg font-bold text-text">
              {unit === 'kg' ? `${toDisplayWeight(tonnage, unit).toLocaleString()} kg` : tonnage.toLocaleString()}
            </div>
            <div className="text-xs text-muted">tonnage</div>
          </div>
          <div className="rounded-xl border border-border bg-bg p-3">
            <div className="text-lg font-bold text-text">{setCount}</div>
            <div className="text-xs text-muted">sets</div>
          </div>
          <div className="rounded-xl border border-border bg-bg p-3">
            <div className="text-lg font-bold text-text">{exerciseCount}</div>
            <div className="text-xs text-muted">exercises</div>
          </div>
        </div>

        {prs.length > 0 ? (
          <ul className="space-y-1">
            {prs.map((pr, i) => (
              <li key={`${pr.exerciseName}-${pr.prType}-${i}`} className="text-sm font-medium text-text">
                {formatPr(pr, unit)}
              </li>
            ))}
          </ul>
        ) : null}

        {shownOutcomes.length > 0 ? (
          <ul className="space-y-1">
            {shownOutcomes.map((outcome, i) => (
              <li key={`${outcome.exerciseName}-${i}`} className="text-sm font-medium text-text">
                {formatProgressionOutcome(outcome, unit)}
              </li>
            ))}
          </ul>
        ) : null}

        {trainingMaxBumps.length > 0 ? (
          <div className="space-y-1 rounded-xl border border-border bg-bg p-3">
            <p className="text-xs font-semibold uppercase tracking-wide text-muted">New cycle — training max increased</p>
            <ul className="space-y-1">
              {trainingMaxBumps.map((bump, i) => (
                <li key={`${bump.name}-${i}`} className="text-sm font-medium text-text">
                  🔺 {bump.name} {formatWeight(bump.previous, unit)} → {formatWeight(bump.next, unit)}
                </li>
              ))}
            </ul>
          </div>
        ) : null}

        {rewards ?? (
          <Button fullWidth onClick={onClose}>
            Done
          </Button>
        )}
      </div>
    </div>
  )
}
