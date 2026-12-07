import { useEffect, useState } from 'react'
import { Navigate, useNavigate } from 'react-router-dom'
import { DndContext, closestCenter, MouseSensor, TouchSensor, KeyboardSensor, useSensor, useSensors } from '@dnd-kit/core'
import type { DragEndEvent } from '@dnd-kit/core'
import { SortableContext, verticalListSortingStrategy, sortableKeyboardCoordinates } from '@dnd-kit/sortable'
import { AppShell } from '../../components/ui/AppShell'
import { Button } from '../../components/ui/Button'
import { useAuth } from '../../lib/useAuth'
import { useActiveWorkout } from '../../data/queries'
import type { ActiveWorkoutBundle } from '../../data/queries'
import type { ProgramExerciseRow } from '../../data/types'
import { useSaveWorkout } from '../../data/mutations'
import { useSwapProgramExercise } from '../../data/saveProgram'
import type { ProgressionExerciseInput, SaveWorkoutResult, TrainingMaxUpdate, WorkoutSessionInput, WorkoutSetInput } from '../../data/mutations'
import { resolveExercisesByName } from '../../data/resolveDraftExercises'
import { buildTodayExerciseIdMap, fetchLastSetsByExercise } from '../../data/exerciseHistory'
import { HOME_WORKOUT_SESSION_TYPE, detectStrengthPRs, sessionTonnage, shapeSetForSave } from '../../domain'
import type { LoggedSet, PersonalRecord, PrType } from '../../domain'
import type { PickedExercise } from '../programs/ExercisePicker'
import { ExerciseCard } from './ExerciseCard'
import { ExercisePickerSheet } from './ExercisePickerSheet'
import { RestTimerPill } from './RestTimerPill'
import { SessionMetaCard } from './SessionMetaCard'
import { SessionTimer } from './SessionTimer'
import { TimerPopup } from './TimerPopup'
import { SubstituteSheet } from './SubstituteSheet'
import { SummarySheet } from './SummarySheet'
import type { ProgressionOutcomeDisplay, SummarySheetProps } from './SummarySheet'
import { useRestTimer } from './restTimer'
import { useSessionStore } from './sessionStore'
import { usePrefs } from '../settings/usePrefs'
import { reorderFromDragEnd } from './dragReorder'
import { LogMenuSheet } from '../shell/LogMenuSheet'

/** Formats a Date as a local-calendar YYYY-MM-DD string. Using
 *  `toISOString().slice(0, 10)` would report the UTC date, which flips to
 *  "tomorrow" for anyone logging a workout late at night in a timezone
 *  behind UTC. */
function localDateString(d: Date): string {
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

/** Maps exerciseName -> exercise_id using the active-program bundle, since
 *  the session store's own `exerciseId` is never populated (sets are keyed
 *  by name during logging, but the DB needs the real exercise row id). */
function buildExerciseIdMap(bundle: ActiveWorkoutBundle): Record<string, string> {
  const map: Record<string, string> = {}
  for (const pe of bundle.programExercises) {
    if (!pe.exercise_id) continue
    const name = bundle.exercisesById[pe.exercise_id]?.name
    if (name) map[name] = pe.exercise_id
  }
  return map
}

/** Finds the `program_exercises` row backing a prescribed exercise on today's program day,
 *  matched by display name — the key the Substitute sheet's "make permanent" write repoints.
 *  Returns null for an exercise that isn't a prescribed slot on today's day (an adhoc add, or
 *  one already swapped in-session), so the caller can hide the permanent-swap option. */
function findTodayProgramExercise(bundle: ActiveWorkoutBundle, exerciseName: string): ProgramExerciseRow | null {
  const day = bundle.days[bundle.cursor.dayIndex]
  if (!day) return null
  for (const pe of bundle.programExercises) {
    if (pe.program_day_id !== day.id) continue
    const name = (pe.exercise_id ? bundle.exercisesById[pe.exercise_id]?.name : undefined) ?? pe.exercise_name
    if (name === exerciseName) return pe
  }
  return null
}

/** Maps the bundle's DB-shaped personal_records rows to the domain
 *  `PersonalRecord` shape `detectStrengthPRs` expects (keyed by exerciseName). */
function mapExistingPRs(bundle: ActiveWorkoutBundle): PersonalRecord[] {
  const out: PersonalRecord[] = []
  for (const row of bundle.personalRecords) {
    const name = row.exercise_id ? bundle.exercisesById[row.exercise_id]?.name : undefined
    if (!name) continue
    out.push({ exerciseName: name, prType: row.pr_type as PrType, value: row.value })
  }
  return out
}

/** Builds `useSaveWorkout`'s `progressionExercises` input: every linear-scheme exercise on
 *  today's program day, resolved to its real `exercise_id` via `exerciseIdByName`. Exercises
 *  with no resolvable id (shouldn't happen for a real linear lift, which always has one) are
 *  skipped — `buildProgressionUpdates` needs a real id to match logged sets against. */
function buildProgressionExercises(
  bundle: ActiveWorkoutBundle,
  exerciseIdByName: Record<string, string>,
): ProgressionExerciseInput[] {
  const day = bundle.program.days[bundle.cursor.dayIndex]
  const out: ProgressionExerciseInput[] = []
  for (const ex of day?.exercises ?? []) {
    if (ex.scheme.type !== 'linear') continue
    const exerciseId = exerciseIdByName[ex.exerciseName]
    if (!exerciseId) continue
    out.push({ exerciseId, exerciseName: ex.exerciseName, tmKey: ex.tmKey, scheme: ex.scheme })
  }
  return out
}

/** Per-exercise lookup (by exerciseName, matching `ProgressionOutcomeSummary.exerciseName`)
 *  of the working-weight key and `failsBeforeDeload`, needed to turn the mutation's bare
 *  outcome (action + nextWeight) into a displayable before/after for `SummarySheet`. */
function buildProgressionMeta(bundle: ActiveWorkoutBundle): Record<string, { key: string; failsBeforeDeload: number }> {
  const day = bundle.program.days[bundle.cursor.dayIndex]
  const out: Record<string, { key: string; failsBeforeDeload: number }> = {}
  for (const ex of day?.exercises ?? []) {
    if (ex.scheme.type !== 'linear' || typeof ex.scheme.progression?.failsBeforeDeload !== 'number') continue
    out[ex.exerciseName] = { key: ex.tmKey ?? ex.exerciseName, failsBeforeDeload: ex.scheme.progression.failsBeforeDeload }
  }
  return out
}

/** Combines `useSaveWorkout`'s bare outcomes (exerciseName/action/nextWeight) with the
 *  pre-save working weight/fails the bundle already had, so `SummarySheet` can show a
 *  "100 → 105 (+5)" delta or a "2/3 fails" count without either side needing to persist
 *  the "before" values itself. */
function buildProgressionOutcomeDisplays(
  bundle: ActiveWorkoutBundle,
  outcomes: SaveWorkoutResult['progressionOutcomes'],
): ProgressionOutcomeDisplay[] {
  const meta = buildProgressionMeta(bundle)
  return outcomes.map((outcome) => {
    const m = meta[outcome.exerciseName]
    const prev = m ? bundle.workingWeights[m.key] : undefined
    return {
      exerciseName: outcome.exerciseName,
      action: outcome.action,
      previousWeight: prev?.weight ?? outcome.nextWeight,
      nextWeight: outcome.nextWeight,
      fails: outcome.action === 'hold' && prev ? prev.fails + 1 : undefined,
      failsBeforeDeload: m?.failsBeforeDeload,
    }
  })
}

/** Resolves the cycle TM bumps (keyed by tmKey) to display rows keyed by exercise name, via
 *  the program's own percentage exercises (tmKey -> exerciseName). A key with no matching
 *  exercise falls back to the raw key rather than being dropped. */
function buildTrainingMaxBumpDisplays(
  bundle: ActiveWorkoutBundle,
  updates: TrainingMaxUpdate[],
): { name: string; previous: number; next: number }[] {
  const nameByTmKey: Record<string, string> = {}
  for (const day of bundle.program.days) {
    for (const ex of day.exercises ?? []) {
      if (ex.tmKey) nameByTmKey[ex.tmKey] = ex.exerciseName
    }
  }
  return updates.map((u) => ({ name: nameByTmKey[u.key] ?? u.key, previous: u.prev_value, next: u.value }))
}

type Summary = Omit<SummarySheetProps, 'onClose'>

/** Active-session logging screen: one ExerciseCard per exercise plus a
 *  sticky "Finish workout" action. Redirects Home when there's no active
 *  session (e.g. a deep link to /workout without starting one first). */
export function WorkoutPage() {
  const navigate = useNavigate()
  const { user } = useAuth()
  const { data: bundle } = useActiveWorkout(user?.id)
  const saveWorkout = useSaveWorkout()
  const swapProgramExercise = useSwapProgramExercise()

  const status = useSessionStore((s) => s.status)
  const clientId = useSessionStore((s) => s.clientId)
  const sessionType = useSessionStore((s) => s.sessionType)
  const dayName = useSessionStore((s) => s.dayName)
  const adhoc = useSessionStore((s) => s.adhoc)
  const exercises = useSessionStore((s) => s.exercises)
  const reset = useSessionStore((s) => s.reset)
  const addExercise = useSessionStore((s) => s.addExercise)
  const removeExercise = useSessionStore((s) => s.removeExercise)
  const replaceExercise = useSessionStore((s) => s.replaceExercise)
  const reorderExercises = useSessionStore((s) => s.reorderExercises)
  const insertExerciseAt = useSessionStore((s) => s.insertExerciseAt)
  const startedAt = useSessionStore((s) => s.startedAt)
  const notes = useSessionStore((s) => s.notes)
  const bodyWeight = useSessionStore((s) => s.bodyWeight)
  const startRest = useRestTimer((s) => s.start)
  const restTimerDefaultSeconds = usePrefs((s) => s.restTimerDefaultSeconds)

  const [summary, setSummary] = useState<Summary | null>(null)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [isResolving, setIsResolving] = useState(false)
  const [sheet, setSheet] = useState<{ mode: 'add'; index?: number } | { mode: 'replace'; exIdx: number } | null>(null)
  const [timerOpen, setTimerOpen] = useState(false)
  const [logMenuOpen, setLogMenuOpen] = useState(false)

  // MouseSensor + TouchSensor (not PointerSensor): a TouchSensor registered alongside
  // PointerSensor never activates on touch (pointerdown wins the race before
  // touchstart), which is the bug this fixes. MouseSensor never fires from a touch,
  // so the two don't race each other.
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 8 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 200, tolerance: 8 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  )

  useEffect(() => () => useRestTimer.getState().skip(), []) // stop the rest timer on unmount

  const todayIdByName = bundle ? buildTodayExerciseIdMap(bundle) : {}

  if (status !== 'active') {
    return <Navigate to="/" replace />
  }

  function handleDragEnd(event: DragEndEvent) {
    const move = reorderFromDragEnd(exercises.map((e) => e.id), event.active.id, event.over?.id ?? null)
    if (move) reorderExercises(move.from, move.to)
  }

  async function handleFinish() {
    // An ad-hoc session logs on its own and doesn't need the program bundle; a program session
    // does (it maps prescribed exercises to ids and advances the cursor).
    if (!clientId || !user || (!adhoc && !bundle)) {
      setErrorMsg('Still loading your program — please wait a moment and try again.')
      return
    }
    setErrorMsg(null)
    setIsResolving(true)
    try {
      const exerciseIdByName = bundle ? buildExerciseIdMap(bundle) : {}
      // Resolve (minting if needed) any exercise whose id we can't get from the program bundle:
      // adhoc adds, AND prescribed exercises whose program row has no exercise_id. The latter is a
      // seeding gap that otherwise makes the save path silently drop the exercise's sets.
      const needsResolve = exercises
        .filter((ex) => ex.adhoc || !(ex.exerciseId ?? exerciseIdByName[ex.exerciseName]))
        .map((ex) => ({ name: ex.exerciseName, kind: ex.kind }))
      const resolvedByName = needsResolve.length > 0 ? await resolveExercisesByName(needsResolve, user.id) : {}

      const loggedSets: LoggedSet[] = []
      const sets: WorkoutSetInput[] = []
      const progressionSets: WorkoutSetInput[] = []
      // Names of exercises we had to drop (see below) — surfaced to the user via the summary
      // sheet, not just a dev console.warn, so this class of data loss is never silent.
      const droppedExerciseNames: string[] = []
      let orderIndex = 0

      for (const exercise of exercises) {
        const resolvedId = exercise.adhoc
          ? (resolvedByName[exercise.exerciseName] ?? null)
          : (exercise.exerciseId ?? exerciseIdByName[exercise.exerciseName] ?? resolvedByName[exercise.exerciseName] ?? null)
        // Spec safety net + Global Constraint "no null exercise_id saves": if an exercise
        // still can't be resolved (shouldn't happen post-resolution), skip all its sets
        // rather than writing rows with a null exercise_id.
        if (resolvedId == null) {
          // Unreachable in normal use (prescribed exercises are always in the program bundle;
          // adhoc exercises always resolve-or-mint — `resolveExercisesByName` either matches or
          // mints every name it's given, or throws, which is caught by the outer try/catch
          // below). This guard only fires on out-of-band data drift. It used to be dev-only —
          // now the rest of the workout still saves, but the dropped exercise is called out to
          // the user in the summary sheet (droppedExerciseNames), not just the console.
          if (import.meta.env.DEV) {
            console.warn(`[workout] dropping sets for unresolved exercise "${exercise.exerciseName}" (no exercise_id)`)
          }
          droppedExerciseNames.push(exercise.exerciseName)
          continue
        }
        exercise.sets.forEach((set, setIdx) => {
          const shaped = shapeSetForSave(exercise.inputType, set)
          if (shaped == null) return // nothing typed for this type's required field(s) — nothing to save
          const row: WorkoutSetInput = {
            exercise_id: resolvedId,
            set_number: setIdx + 1,
            weight: shaped.weight,
            reps: shaped.reps,
            duration_seconds: shaped.durationSeconds,
            rpe: set.rpe ?? null,
            is_warmup: set.isWarmup ?? false,
            order_index: orderIndex++,
            prescription_index: set.prescriptionIndex ?? null,
          }
          sets.push(row)
          if (set.isWarmup) return // saved to p_sets, but excluded from tonnage/PR + progression
          // loggedSets feeds sessionTonnage/detectStrengthPRs — only weighted/bodyweight
          // rows have a real reps count; a timed/weighted_time set is excluded, not
          // zeroed, so a hold never fabricates "0 volume" or corrupts a PR comparison.
          if (exercise.inputType === 'weighted' || exercise.inputType === 'bodyweight') {
            loggedSets.push({ exerciseName: exercise.exerciseName, weight: shaped.weight ?? 0, reps: shaped.reps ?? 0 })
          }
          // progressionSets feeds buildProgressionUpdates, which expects a real reps
          // count against a linear scheme's prescribed reps — a prescribed exercise
          // overridden to timed/weighted_time/bodyweight mid-session contributes no
          // progression update this session (not a fail, not a crash).
          if (!exercise.adhoc && exercise.inputType === 'weighted') progressionSets.push(row)
        })
      }

      const tonnage = sessionTonnage(loggedSets)
      const exerciseCount = new Set(loggedSets.map((s) => s.exerciseName)).size
      const prs = detectStrengthPRs(loggedSets, bundle ? mapExistingPRs(bundle) : [])

      const now = new Date()
      const timerFields = startedAt
        ? {
            duration_minutes: Math.round((now.getTime() - new Date(startedAt).getTime()) / 60000),
            start_time: startedAt,
            end_time: now.toISOString(),
          }
        : {}

      const session: WorkoutSessionInput = {
        discipline: 'strength',
        // An ad-hoc session saves as 'Ad-hoc workout' unless it was started from a template that
        // names itself (the home workout); a plain blank session's store type is 'Ad-hoc'.
        session_type: adhoc
          ? (sessionType === HOME_WORKOUT_SESSION_TYPE ? HOME_WORKOUT_SESSION_TYPE : 'Ad-hoc workout')
          : (dayName ?? sessionType ?? undefined),
        date: localDateString(now),
        // Ad-hoc sessions aren't tied to a program day, so they carry no program variant/week.
        program_variant: adhoc ? null : bundle?.program.name,
        program_week: adhoc ? null : bundle?.cursor.week,
        status: 'completed',
        notes: notes.trim() || null,
        body_weight: bodyWeight,
        ...timerFields,
      }

      const programId = adhoc ? undefined : bundle?.days[0]?.program_id
      const progressionExercises = adhoc || !bundle ? [] : buildProgressionExercises(bundle, exerciseIdByName)

      saveWorkout.mutate(
        {
          clientId,
          session,
          sets,
          progressionSets,
          program: bundle?.program,
          cursor: bundle?.cursor,
          programId,
          adhoc,
          progressionExercises,
          workingWeights: bundle?.workingWeights,
          trainingMaxes: adhoc ? undefined : bundle?.trainingMaxes,
        },
        {
          onSuccess: (result) => {
            useRestTimer.getState().skip() // stop any running rest timer on finish
            // Ad-hoc (or no-program) sessions carry no progression/TM bumps — both come back empty.
            const progressionOutcomes = bundle ? buildProgressionOutcomeDisplays(bundle, result.progressionOutcomes) : []
            const trainingMaxBumps = bundle ? buildTrainingMaxBumpDisplays(bundle, result.trainingMaxUpdates) : []
            setSummary({ tonnage, setCount: loggedSets.length, exerciseCount, prs, progressionOutcomes, trainingMaxBumps, droppedExerciseNames })
          },
          onError: (err) => {
            setErrorMsg(err.message || 'Could not save your workout. Please try again.')
          },
        },
      )
    } catch (err) {
      setErrorMsg((err as Error).message || 'Could not save your workout. Please try again.')
    } finally {
      setIsResolving(false)
    }
  }

  function handleSummaryClose() {
    setSummary(null)
    reset()
    navigate('/')
  }

  function handleAddPick(pick: PickedExercise) {
    if (!sheet || sheet.mode !== 'add') return
    if (sheet.index !== undefined) insertExerciseAt(sheet.index, pick)
    else addExercise(pick)
    setSheet(null)
  }

  function handleSubstitute(pick: PickedExercise, makePermanent: boolean) {
    if (!sheet || sheet.mode !== 'replace') return
    const exIdx = sheet.exIdx
    const targetName = exercises[exIdx]?.exerciseName
    replaceExercise(exIdx, pick) // in-session swap: clears synchronously (Spec A), preserves the slot id

    // Optional permanent swap: repoint the underlying program slot so the substitution
    // sticks for future workouts. Only fires for a real prescribed slot on today's day
    // (findTodayProgramExercise ↔ SubstituteSheet's `canPersist`); errors surface inline
    // but never block the in-session swap that already happened above.
    if (makePermanent && bundle && targetName) {
      const pe = findTodayProgramExercise(bundle, targetName)
      if (pe) {
        swapProgramExercise.mutate(
          { programExerciseId: pe.id, newExerciseName: pick.exerciseName, newKind: pick.kind },
          { onError: (err) => setErrorMsg(err.message || 'Could not update your program.') },
        )
      }
    }

    if (pick.exerciseId && user) {
      fetchLastSetsByExercise([pick.exerciseId], user.id)
        .then((byId) => {
          const lastSets = byId[pick.exerciseId!]
          if (!lastSets) return
          const ex = useSessionStore.getState().exercises[exIdx]
          // Race guard: the slot still holds the exercise this fetch was for (a later swap to a
          // different exercise changes exerciseId and correctly drops this stale fetch), AND
          // every set is still untouched (the shape replaceExercise left).
          if (!ex || ex.exerciseId !== pick.exerciseId) return
          if (!ex.sets.every((s) => s.weight == null && s.reps == null && !s.done)) return
          lastSets.forEach((ls, i) => {
            if (i < ex.sets.length) {
              // Prefill weight/reps AND duration so a swapped-in timed or bodyweight exercise
              // carries its last values, just like a weighted one carries its last load.
              useSessionStore.getState().updateSet(exIdx, i, { weight: ls.weight, reps: ls.reps, durationSeconds: ls.durationSeconds ?? null })
            }
          })
        })
        .catch(() => {}) // no history / fetch error → leave blank
    }
    setSheet(null)
  }

  return (
    <>
      <AppShell
        title={dayName ?? (sessionType === HOME_WORKOUT_SESSION_TYPE ? HOME_WORKOUT_SESSION_TYPE : 'Workout')}
        right={
          <div className="flex items-center gap-2">
            {startedAt ? <SessionTimer startedAt={startedAt} onOpen={() => setTimerOpen(true)} /> : null}
            <button
              type="button"
              onClick={() => startRest(restTimerDefaultSeconds)}
              aria-label="Start rest timer"
              className="flex h-9 w-9 items-center justify-center rounded-lg border border-border bg-surface text-text"
            >
              ⏱
            </button>
            <button
              type="button"
              aria-label="Log another session"
              onClick={() => setLogMenuOpen(true)}
              className="flex h-9 w-9 items-center justify-center rounded-lg border border-border bg-surface text-xl font-semibold text-text"
            >
              +
            </button>
          </div>
        }
      >
        <div className="space-y-3 pb-24">
          <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
            <SortableContext items={exercises.map((e) => e.id)} strategy={verticalListSortingStrategy}>
              {exercises.map((exercise, exIdx) => (
                <div key={exercise.id} className="space-y-1">
                  <button
                    type="button"
                    onClick={() => setSheet({ mode: 'add', index: exIdx })}
                    className="w-full rounded-lg py-0.5 text-center text-xs font-medium text-muted hover:text-text"
                  >
                    + Add exercise here
                  </button>
                  <ExerciseCard
                    exIdx={exIdx}
                    exercise={exercise}
                    exerciseId={exercise.exerciseId ?? todayIdByName[exercise.exerciseName] ?? null}
                    onRemove={() => removeExercise(exIdx)}
                    onReplace={() => setSheet({ mode: 'replace', exIdx })}
                  />
                </div>
              ))}
            </SortableContext>
          </DndContext>
          <Button variant="secondary" fullWidth onClick={() => setSheet({ mode: 'add' })}>
            + Add exercise
          </Button>
          <SessionMetaCard />
        </div>

        <div
          className="fixed inset-x-0 bottom-0 border-t border-border bg-bg/95 p-4 backdrop-blur-sm"
          style={{ paddingBottom: 'calc(env(safe-area-inset-bottom) + 1rem)' }}
        >
          <div className="mx-auto w-full max-w-md">
            {errorMsg ? (
              <p role="alert" className="mb-2 text-sm text-danger">
                {errorMsg}
              </p>
            ) : null}
            <Button fullWidth onClick={handleFinish} disabled={isResolving || saveWorkout.isPending}>
              {isResolving || saveWorkout.isPending ? 'Saving…' : 'Finish workout'}
            </Button>
          </div>
        </div>
      </AppShell>

      {summary ? <SummarySheet {...summary} onClose={handleSummaryClose} /> : null}

      {timerOpen ? <TimerPopup onClose={() => setTimerOpen(false)} /> : null}

      <LogMenuSheet open={logMenuOpen} onClose={() => setLogMenuOpen(false)} exclude="strength" />

      <RestTimerPill />

      {sheet ? (
        sheet.mode === 'replace' ? (
          <SubstituteSheet
            currentExerciseId={exercises[sheet.exIdx]?.exerciseId ?? todayIdByName[exercises[sheet.exIdx]?.exerciseName ?? ''] ?? null}
            currentName={exercises[sheet.exIdx]?.exerciseName ?? ''}
            canPersist={!!(bundle && findTodayProgramExercise(bundle, exercises[sheet.exIdx]?.exerciseName ?? ''))}
            onPick={handleSubstitute}
            onClose={() => setSheet(null)}
          />
        ) : (
          <ExercisePickerSheet onPick={handleAddPick} onClose={() => setSheet(null)} />
        )
      ) : null}
    </>
  )
}
