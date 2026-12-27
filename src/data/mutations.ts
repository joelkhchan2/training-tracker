import { useMutation, useQueryClient } from '@tanstack/react-query'
import type { Cursor, Discipline, LinearProgressionAction, Program, Scheme, TrainingMaxes } from '../domain'
import { advanceCursor, applyLinearProgression, applyProgression, isTmBumpDue } from '../domain'
import { getSupabase } from './supabase'
import type { StrengthSetRow } from './types'

/** Shape of `p_session` passed to the `log_workout` RPC. `user_id`/`id`/timestamps are
 *  server-assigned; the client only supplies what it knows about the workout. */
export interface WorkoutSessionInput {
  discipline: Discipline
  session_type?: string | null
  date?: string
  start_time?: string
  end_time?: string | null
  duration_minutes?: number | null
  body_weight?: number | null
  program_variant?: string | null
  program_week?: number | null
  notes?: string | null
  status?: 'active' | 'completed'
}

/** Shape of one element of `p_sets` passed to the `log_workout` RPC. */
export type WorkoutSetInput = Pick<StrengthSetRow, 'exercise_id' | 'set_number'> &
  Partial<Pick<StrengthSetRow, 'weight' | 'reps' | 'rpe' | 'is_warmup' | 'order_index' | 'duration_seconds'>> & {
    /** Original index into the exercise's `scheme.sets` (see sessionStore `SessionSet.prescriptionIndex`).
     *  Not persisted — the RPC ignores unknown keys — used only to match logged sets to prescribed
     *  sets by a stable key. Null/undefined for user-added extra sets. */
    prescription_index?: number | null
  }

export interface SavePlan {
  nextCursor: Cursor
  cycleComplete: boolean
  lastAdvanceKey: string
}

/** Pure cursor-advance + program_state payload shaping, split out of the mutation so it's
 *  testable without a mocked Supabase client. */
export function buildSavePlan(program: Program, cursor: Cursor): SavePlan {
  const { cursor: nextCursor, cycleComplete } = advanceCursor(program, cursor)
  const lastAdvanceKey = `${nextCursor.cycle}-${nextCursor.week}-${nextCursor.dayIndex}`
  return { nextCursor, cycleComplete, lastAdvanceKey }
}

/** One training-max row to upsert on cycle completion. */
export interface TrainingMaxUpdate {
  key: string
  /** Absolute new value (not a delta) — see `buildTrainingMaxUpdates`. */
  value: number
  /** The pre-bump value, kept for history/display (training_maxes.prev_value). */
  prev_value: number
}

/** The training-max bumps to persist when a cycle completes: the program's `progressionRule`
 *  (5/3/1's `cycle_tm_bump`, or a linear `add`) applied to the pre-save maxes, as ABSOLUTE new
 *  values. Only keys that actually change are returned — a `cycle_tm_bump` lift the user never
 *  set a max for (prev undefined) is skipped rather than invented. Returns [] when the program
 *  has no `progressionRule`. Absolute (not delta) values are what make the RPC upsert
 *  idempotent: replaying the same save re-writes the same numbers instead of bumping twice.
 *
 *  This is the fix for 5/3/1 not progressing across cycles — `applyProgression` existed in the
 *  domain but was never called by the save path (only `applyLinearProgression` was). */
export function buildTrainingMaxUpdates(program: Program, currentMaxes: TrainingMaxes): TrainingMaxUpdate[] {
  if (!program.progressionRule) return []
  const next = applyProgression(program, currentMaxes)
  const out: TrainingMaxUpdate[] = []
  for (const [key, value] of Object.entries(next)) {
    const prev = currentMaxes[key]
    if (prev === undefined || value === prev) continue
    out.push({ key, value, prev_value: prev })
  }
  return out
}

/** The training-max bumps due when the day at `cursor` is completed: `buildTrainingMaxUpdates`
 *  gated by `isTmBumpDue`, so it is [] except at the program's bump points. The single entry
 *  point for every path that completes a day (strength save, climbing/cardio save, skip). */
export function planTrainingMaxBump(program: Program, cursor: Cursor, currentMaxes: TrainingMaxes): TrainingMaxUpdate[] {
  return isTmBumpDue(program, cursor) ? buildTrainingMaxUpdates(program, currentMaxes) : []
}

/** Working-weight state keyed the same way `getPrescription`'s `workingWeights` arg and
 *  `queries.ts`'s `ActiveWorkoutBundle.workingWeights` are (`tmKey ?? exerciseName`). */
export type WorkingWeights = Record<string, { weight: number; fails: number }>

/** The subset of a program exercise `buildProgressionUpdates` needs: enough to find its
 *  logged sets (`exerciseId`), look up its working weight (`tmKey`/`exerciseName`), read
 *  its prescribed reps/AMRAP target off `scheme`, and apply the `linear` scheme's
 *  `progression` config. Exercises with a non-linear scheme are skipped — they
 *  contribute nothing to `p_progress`. */
export interface ProgressionExerciseInput {
  exerciseId: string
  exerciseName: string
  tmKey?: string
  scheme: Scheme
}

/** One element of the `p_progress` array passed to the `log_workout` RPC. */
export interface ProgressUpdate {
  program_id: string
  exercise_id: string
  current_weight: number
  consecutive_fails: number
}

/** Human-readable summary of what `applyLinearProgression` decided for one exercise,
 *  for the post-save summary screen (Task 5) to display. */
export interface ProgressionOutcomeSummary {
  exerciseName: string
  action: LinearProgressionAction
  nextWeight: number
}

export interface ProgressionPlan {
  updates: ProgressUpdate[]
  outcomes: ProgressionOutcomeSummary[]
}

/**
 * Pure progression-plan building, split out of the mutation so it's testable without a
 * mocked Supabase client. For each `linear`-scheme exercise: matches its logged sets (by
 * the stable `prescription_index` captured at prescription time, not by `set_number` —
 * which is just the recomputed array position at save time and shifts when a set is
 * added/removed mid-session) to find whether every non-AMRAP
 * prescribed set met its reps (`allWorkingSetsMet`) and what the AMRAP set's logged reps
 * were (`amrapReps`, against `targetReps`), then feeds that plus the exercise's current
 * working weight/fails into `applyLinearProgression` using the scheme's `progression` config.
 *
 * Exercises with a non-linear scheme, or no logged sets at all (not part of this session),
 * are skipped entirely — they contribute nothing to `updates`.
 */
export function buildProgressionUpdates(
  programId: string,
  exercises: ProgressionExerciseInput[],
  loggedSets: WorkoutSetInput[],
  workingWeights: WorkingWeights,
): ProgressionPlan {
  const updates: ProgressUpdate[] = []
  const outcomes: ProgressionOutcomeSummary[] = []

  for (const ex of exercises) {
    if (ex.scheme.type !== 'linear') continue
    // Defense-in-depth: schemes are normalized at the DB boundary (normalizeScheme in
    // queries.ts), but never let a malformed linear scheme reach `.sets.forEach` /
    // `applyLinearProgression(progression)` — that would crash the Finish-Workout save.
    if (!Array.isArray(ex.scheme.sets) || typeof ex.scheme.progression?.failsBeforeDeload !== 'number') continue

    const setsForExercise = loggedSets.filter(s => s.exercise_id === ex.exerciseId)
    if (setsForExercise.length === 0) continue

    // Match prescribed sets to logged sets by the stable prescription index, not by
    // set_number: set_number is the recomputed array position at save time, which shifts
    // when a set is added/removed mid-session and would misidentify the AMRAP set.
    const byPrescriptionIndex = new Map(
      setsForExercise
        .filter(s => s.prescription_index != null)
        .map(s => [s.prescription_index as number, s]),
    )

    let allWorkingSetsMet = true
    const loggedWeights: number[] = []
    let amrapReps = 0
    let targetReps = 0

    ex.scheme.sets.forEach((prescribed, i) => {
      const logged = byPrescriptionIndex.get(i)
      if (logged?.weight) loggedWeights.push(logged.weight)
      if (prescribed.amrap) {
        amrapReps = logged?.reps ?? 0
        targetReps = prescribed.targetReps ?? prescribed.reps
      } else if ((logged?.reps ?? 0) < prescribed.reps) {
        allWorkingSetsMet = false
      }
    })

    const key = ex.tmKey ?? ex.exerciseName
    const current = workingWeights[key] ?? { weight: 0, fails: 0 }

    // Progress from the load actually lifted, not just the stored one: doing every set heavier
    // than planned moves the base up; doing them lighter than planned is not a success at the
    // planned weight. A lift with no stored weight yet starts from what was logged.
    const lifted = loggedWeights.length === ex.scheme.sets.length ? Math.min(...loggedWeights) : null
    let currentWeight = current.weight
    if (lifted != null && allWorkingSetsMet) {
      if (lifted > currentWeight || currentWeight === 0) currentWeight = lifted
      else if (lifted < currentWeight) allWorkingSetsMet = false
    }

    const outcome = applyLinearProgression(ex.scheme.progression, {
      currentWeight,
      fails: current.fails,
      allWorkingSetsMet,
      amrapReps,
      targetReps,
    })

    updates.push({
      program_id: programId,
      exercise_id: ex.exerciseId,
      current_weight: outcome.nextWeight,
      consecutive_fails: outcome.nextFails,
    })
    outcomes.push({
      exerciseName: ex.exerciseName,
      action: outcome.action,
      nextWeight: outcome.nextWeight,
    })
  }

  return { updates, outcomes }
}

export interface SaveWorkoutInput {
  clientId: string
  session: WorkoutSessionInput
  sets: WorkoutSetInput[]
  /** Sets to consider for linear-progression matching — defaults to `sets`. WorkoutPage passes
   *  a prescribed-only subset (excludes adhoc/added exercises) so an added exercise whose
   *  exercise_id coincidentally matches a programmed linear lift can't trigger a spurious deload. */
  progressionSets?: WorkoutSetInput[]
  /** The active program + cursor drive the cursor advance and progression. Optional because an
   *  ad-hoc session (`adhoc: true`) advances nothing and may run with no active program at all. */
  program?: Program
  cursor?: Cursor
  /** Needed to build `p_progress` rows; omit (along with `progressionExercises` /
   *  `workingWeights`) when the session has no linear-progression exercises to update. */
  programId?: string
  progressionExercises?: ProgressionExerciseInput[]
  workingWeights?: WorkingWeights
  /** The user's current training maxes (bundle.trainingMaxes), used to compute the cycle
   *  TM bump for percentage/5-3-1 programs. Omit when the program has no `progressionRule`
   *  or you don't want the bump applied. */
  trainingMaxes?: TrainingMaxes
  /** True for an off-program ad-hoc session (the "+ Log" blank strength workout): the sets are
   *  saved but the program cursor is NOT advanced and no progression / TM bump is applied. */
  adhoc?: boolean
  /** False when the program has already moved past the day this session was started on (the day
   *  was skipped, or done elsewhere, while the workout was open): sets and progression are saved
   *  but the cursor is left alone, so finishing late can never skip a day. Default true. */
  advance?: boolean
}

export interface SaveWorkoutResult {
  sessionId: string
  cycleComplete: boolean
  /** The cursor after this save (unchanged for an ad-hoc session; undefined only when an ad-hoc
   *  session ran with no active program/cursor at all). */
  nextCursor?: Cursor
  progressionOutcomes: ProgressionOutcomeSummary[]
  /** Training-max bumps written this save (cycle completion only); empty otherwise. Lets the
   *  summary acknowledge "Squat 200 → 210" without re-deriving it. */
  trainingMaxUpdates: TrainingMaxUpdate[]
}

/** Saves a strength session and advances the user's program cursor via the atomic
 *  `log_workout` RPC (the RPC applies both under a single transaction — see
 *  0005_log_workout_advance.sql), then invalidates `['activeWorkout']` so the next
 *  screen reflects it. */
export function useSaveWorkout() {
  const queryClient = useQueryClient()

  return useMutation<SaveWorkoutResult, Error, SaveWorkoutInput>({
    mutationFn: async ({ clientId, session, sets, progressionSets, program, cursor, programId, progressionExercises, workingWeights, trainingMaxes, adhoc, advance = true }) => {
      const supabase = getSupabase()

      // An ad-hoc session is logged on its own: no cursor advance, no progression, no TM bump.
      const plan = !adhoc && advance && program && cursor ? buildSavePlan(program, cursor) : null

      const { updates, outcomes } = !adhoc && programId && progressionExercises && workingWeights
        ? buildProgressionUpdates(programId, progressionExercises, progressionSets ?? sets, workingWeights)
        : { updates: [] as ProgressUpdate[], outcomes: [] as ProgressionOutcomeSummary[] }

      // TM bump (5/3/1 et al.): only when this save completes a bump point (cycle end, or the
      // rule's `bumpAfterWeeks`), and only when the caller
      // supplied the current maxes. Absolute values keep the RPC upsert idempotent.
      const trainingMaxUpdates = plan && trainingMaxes && program && cursor
        ? planTrainingMaxBump(program, cursor, trainingMaxes)
        : []

      const rpcParams: Record<string, unknown> = {
        p_client_id: clientId,
        p_session: session,
        p_sets: sets,
      }
      // Omitting p_next_cursor leaves the program cursor untouched (the RPC only advances when
      // it's non-null) — exactly what an ad-hoc session needs.
      if (plan) {
        rpcParams.p_next_cursor = plan.nextCursor
        rpcParams.p_last_advance_key = plan.lastAdvanceKey
      }
      if (updates.length > 0) rpcParams.p_progress = updates
      if (trainingMaxUpdates.length > 0) rpcParams.p_training_maxes = trainingMaxUpdates

      const { data: sessionId, error: rpcError } = await supabase.rpc('log_workout', rpcParams)
      if (rpcError) throw rpcError

      return {
        sessionId: sessionId as string,
        cycleComplete: plan?.cycleComplete ?? false,
        nextCursor: plan?.nextCursor ?? cursor,
        progressionOutcomes: outcomes,
        trainingMaxUpdates,
      }
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['activeWorkout'] })
      queryClient.invalidateQueries({ queryKey: ['sessionHistory'] })
      queryClient.invalidateQueries({ queryKey: ['exerciseHistory'] })
      queryClient.invalidateQueries({ queryKey: ['personalRecords'] })
      queryClient.invalidateQueries({ queryKey: ['game'] })
    },
  })
}
