import { useEffect, useState } from 'react'
import { Navigate, useNavigate } from 'react-router-dom'
import { DndContext, closestCenter, MouseSensor, TouchSensor, KeyboardSensor, useSensor, useSensors } from '@dnd-kit/core'
import type { DragEndEvent } from '@dnd-kit/core'
import { SortableContext, verticalListSortingStrategy, sortableKeyboardCoordinates } from '@dnd-kit/sortable'
import { AppShell } from '../../components/ui/AppShell'
import { Button } from '../../components/ui/Button'
import { OfflineNote } from '../../components/ui/OfflineNote'
import { useAuth } from '../../lib/useAuth'
import { useActiveWorkout } from '../../data/queries'
import type { ActiveWorkoutBundle } from '../../data/queries'
import type { ProgramExerciseRow } from '../../data/types'
import { useSaveWorkout } from '../../data/mutations'
import { usePersonalRecords } from '../../data/personalRecords'
import type { StrengthRecord } from '../../data/personalRecords'
import { useSwapProgramExercise } from '../../data/saveProgram'
import type { ProgressionExerciseInput, SaveWorkoutResult, TrainingMaxUpdate, WorkoutSessionInput, WorkoutSetInput } from '../../data/mutations'
import { resolveExercisesByName } from '../../data/resolveDraftExercises'
import { buildTodayExerciseIdMap, fetchLastSetsByExercise } from '../../data/exerciseHistory'
import { detectStrengthPRs, sessionTonnage, shapeSetForSave, localDateString } from '../../domain'
import type { Cursor, LoggedSet, PersonalRecord } from '../../domain'
import type { PickedExercise } from '../programs/ExercisePicker'
import { ExerciseCard } from './ExerciseCard'
import { ExercisePickerSheet } from './ExercisePickerSheet'
import { RestTimerPill } from './RestTimerPill'
import { FinishSheet } from './FinishSheet'
import { planFinish } from './finishPlan'
import { SessionMetaCard } from './SessionMetaCard'
import { SessionTimer } from './SessionTimer'
import { TimerPopup } from './TimerPopup'
import { SubstituteSheet } from './SubstituteSheet'
import { SessionRewards } from '../game/SessionRewards'
import { useGameBefore, type SavedMark } from '../game/useGameBefore'
import { SummarySheet } from './SummarySheet'
import type { ProgressionOutcomeDisplay, SummarySheetProps } from './SummarySheet'
import { useRestTimer } from './restTimer'
import { useSessionStore } from './sessionStore'
import { usePrefs } from '../settings/usePrefs'
import { reorderFromDragEnd } from './dragReorder'
import { LogMenuSheet } from '../shell/LogMenuSheet'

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

/** Maps the reconciled records (stored rows + every logged set) to the shape `detectStrengthPRs`
 *  expects. The stored personal_records rows alone are not enough: nothing writes strength PRs to
 *  them after a save, so comparing with those announced the same "PR" again every session. */
function mapExistingPRs(records: StrengthRecord[]): PersonalRecord[] {
  return records.flatMap((r) => (r.bestE1rm > 0 ? [{ exerciseName: r.exerciseName, prType: 'e1rm' as const, value: r.bestE1rm }] : []))
}

/** Builds `useSaveWorkout`'s `progressionExercises` input: every linear-scheme exercise on
 *  today's program day, resolved to its real `exercise_id` via `exerciseIdByName`. Exercises
 *  with no resolvable id (shouldn't happen for a real linear lift, which always has one) are
 *  skipped — `buildProgressionUpdates` needs a real id to match logged sets against. */
function buildProgressionExercises(
  bundle: ActiveWorkoutBundle,
  dayIndex: number,
  exerciseIdByName: Record<string, string>,
): ProgressionExerciseInput[] {
  const day = bundle.program.days[dayIndex]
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
function buildProgressionMeta(bundle: ActiveWorkoutBundle, dayIndex: number): Record<string, { key: string; failsBeforeDeload: number }> {
  const day = bundle.program.days[dayIndex]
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
  dayIndex: number,
  outcomes: SaveWorkoutResult['progressionOutcomes'],
): ProgressionOutcomeDisplay[] {
  const meta = buildProgressionMeta(bundle, dayIndex)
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

/** True when two cursors point at the same program day. */
function sameDay(a: Cursor, b: Cursor): boolean {
  return a.cycle === b.cycle && a.week === b.week && a.dayIndex === b.dayIndex
}

type Summary = { sheet: Omit<SummarySheetProps, 'onClose' | 'rewards'>; saved: SavedMark }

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
  const sessionProgramId = useSessionStore((s) => s.programId)
  const sessionCursor = useSessionStore((s) => s.cursor)
  const lastActivityAt = useSessionStore((s) => s.lastActivityAt)
  const { data: records } = usePersonalRecords(user?.id)
  const startRest = useRestTimer((s) => s.start)
  const restTimerDefaultSeconds = usePrefs((s) => s.restTimerDefaultSeconds)

  const gameBefore = useGameBefore()
  const [summary, setSummary] = useState<Summary | null>(null)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [isResolving, setIsResolving] = useState(false)
  const [sheet, setSheet] = useState<{ mode: 'add'; index?: number } | { mode: 'replace'; exIdx: number } | null>(null)
  const [timerOpen, setTimerOpen] = useState(false)
  const [finishAsk, setFinishAsk] = useState(false)
  const [confirmDiscard, setConfirmDiscard] = useState(false)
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

  // Saving clears the session at once (so closing the app on the summary cannot leave a finished
  // workout open to be saved again); the summary outlives it.
  if (summary) return <SummarySheet {...summary.sheet} rewards={<SessionRewards saved={summary.saved} doneTo="/" />} onClose={() => navigate('/')} />
  if (status !== 'active') {
    return <Navigate to="/" replace />
  }

  function handleFinishTap() {
    setErrorMsg(null)
    const plan = planFinish(exercises, startedAt, lastActivityAt ?? null, new Date())
    if (plan.filled === 0) {
      setErrorMsg('Nothing to save yet. Enter at least one set, or discard this workout below.')
      return
    }
    if (plan.ask) setFinishAsk(true)
    else void handleFinish({ date: plan.date, onlyDone: false })
  }

  function handleDragEnd(event: DragEndEvent) {
    const move = reorderFromDragEnd(exercises.map((e) => e.id), event.active.id, event.over?.id ?? null)
    if (move) reorderExercises(move.from, move.to)
  }

  async function handleFinish(choice: { date: string; onlyDone: boolean }) {
    setFinishAsk(false)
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
        // Nothing to save here: skip it, so an untouched exercise is never reported as lost.
        if (choice.onlyDone && !exercise.sets.some((s) => s.done)) continue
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
          if (choice.onlyDone && !set.done) return // the user chose to save only what they ticked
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
      // Without the history there is nothing honest to compare with, so claim no PRs. A first-ever log is a
      // baseline, not a record, and session volume is not a strength PR.
      const prs = records ? detectStrengthPRs(loggedSets, mapExistingPRs(records.strength)).filter((p) => p.prType === 'e1rm' && p.oldValue != null) : []

      const plan = planFinish(exercises, startedAt, lastActivityAt ?? null, new Date())
      const timerFields = startedAt
        ? { duration_minutes: plan.durationMinutes, start_time: startedAt, end_time: plan.endTime }
        : {}

      // The program day this workout belongs to is the one it was started on. If the program has
      // moved on since, save the sets and progression but leave the cursor where it is.
      const samePlan = !!bundle && (!sessionProgramId || sessionProgramId === bundle.programId)
      const cursor = sessionCursor ?? bundle?.cursor
      const onProgram = !adhoc && samePlan
      const advance = onProgram && !!bundle && !!cursor && sameDay(cursor, bundle.cursor)

      const session: WorkoutSessionInput = {
        discipline: 'strength',
        session_type: adhoc ? 'Ad-hoc workout' : (dayName ?? sessionType ?? undefined),
        date: choice.date,
        // Ad-hoc sessions aren't tied to a program day, so they carry no program variant/week.
        program_variant: onProgram ? bundle?.program.name : null,
        program_week: onProgram ? cursor?.week : null,
        status: 'completed',
        notes: notes.trim() || null,
        body_weight: bodyWeight,
        ...timerFields,
      }

      const programId = onProgram ? bundle?.days[0]?.program_id : undefined
      const progressionExercises = !onProgram || !bundle || !cursor ? [] : buildProgressionExercises(bundle, cursor.dayIndex, exerciseIdByName)

      const result = await saveWorkout.mutateAsync({
        clientId,
        session,
        sets,
        progressionSets,
        program: bundle?.program,
        cursor,
        programId,
        adhoc,
        advance,
        progressionExercises,
        workingWeights: bundle?.workingWeights,
        trainingMaxes: !onProgram ? undefined : bundle?.trainingMaxes,
      })
      // Clears even if this page was left while the save was in flight, so a saved workout can
      // never be resumed and saved again.
      reset()
      useRestTimer.getState().skip()
      // Ad-hoc (or no-program) sessions carry no progression/TM bumps: both come back empty.
      const progressionOutcomes = bundle && cursor ? buildProgressionOutcomeDisplays(bundle, cursor.dayIndex, result.progressionOutcomes) : []
      const trainingMaxBumps = bundle ? buildTrainingMaxBumpDisplays(bundle, result.trainingMaxUpdates) : []
      setSummary({
        sheet: { tonnage, setCount: loggedSets.length, exerciseCount, prs, progressionOutcomes, trainingMaxBumps, droppedExerciseNames },
        saved: { before: gameBefore, savedAt: Date.now() },
      })
    } catch (err) {
      setErrorMsg((err as Error).message || 'Could not save your workout. Please try again.')
    } finally {
      setIsResolving(false)
    }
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
        title={dayName ?? 'Workout'}
        onBack={() => navigate('/')}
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
          {confirmDiscard ? (
            <div className="space-y-2 rounded-xl border border-danger p-3">
              <p className="text-sm text-text">Discard this workout? Nothing in it will be saved.</p>
              <div className="flex gap-2">
                <Button variant="secondary" fullWidth onClick={() => setConfirmDiscard(false)}>Keep it</Button>
                <Button variant="secondary" fullWidth className="text-danger" onClick={() => { useRestTimer.getState().skip(); reset(); navigate('/') }}>Discard</Button>
              </div>
            </div>
          ) : (
            <Button variant="ghost" fullWidth className="text-danger" onClick={() => setConfirmDiscard(true)}>Discard workout</Button>
          )}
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
            <OfflineNote show={saveWorkout.isPaused} />
            <Button fullWidth onClick={handleFinishTap} disabled={isResolving || saveWorkout.isPending}>
              {isResolving || saveWorkout.isPending ? 'Saving…' : 'Finish workout'}
            </Button>
          </div>
        </div>
      </AppShell>

      {finishAsk ? (
        <FinishSheet plan={planFinish(exercises, startedAt, lastActivityAt ?? null, new Date())} today={localDateString(new Date())} onSave={(c) => void handleFinish(c)} onClose={() => setFinishAsk(false)} />
      ) : null}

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
