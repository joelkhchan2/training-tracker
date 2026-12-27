import { useEffect, useState } from 'react'
import { Navigate, useLocation, useNavigate } from 'react-router-dom'
import { DndContext, closestCenter, MouseSensor, TouchSensor, KeyboardSensor, useSensor, useSensors } from '@dnd-kit/core'
import type { DragEndEvent } from '@dnd-kit/core'
import { SortableContext, verticalListSortingStrategy, sortableKeyboardCoordinates } from '@dnd-kit/sortable'
import { AppShell } from '../../components/ui/AppShell'
import { Card } from '../../components/ui/Card'
import { Button } from '../../components/ui/Button'
import { OfflineNote } from '../../components/ui/OfflineNote'
import { DateField } from '../../components/ui/DateField'
import { Textarea } from '../../components/ui/Textarea'
import { formatVGrade, normalizeClimbingEntries, isLoggableDate, localDateString, shapeSetForSave } from '../../domain'
import { useAuth } from '../../lib/useAuth'
import { useProfile } from '../../data/profile'
import { useActiveWorkout } from '../../data/queries'
import { planDayAdvance, programDayOf } from '../../data/programDay'
import { useSaveWorkout } from '../../data/mutations'
import type { WorkoutSessionInput, WorkoutSetInput } from '../../data/mutations'
import { resolveExercisesByName } from '../../data/resolveDraftExercises'
import { useLogClimbing } from '../../data/logClimbing'
import { useClimbingDraft } from './climbingDraftStore'
import { GRADES } from './grades'
import { GradeLogger } from './GradeLogger'
import { ProgramDayCheckbox } from '../shell/ProgramDayCheckbox'
import { SavedScreen } from '../game/SavedScreen'
import { useGameBefore, type SavedMark } from '../game/useGameBefore'
import { LogMenuSheet } from '../shell/LogMenuSheet'
import { planFinish } from '../workout/finishPlan'
import { useSessionStore } from '../workout/sessionStore'
import { ExerciseCard } from '../workout/ExerciseCard'
import { ExercisePickerSheet } from '../workout/ExercisePickerSheet'
import { SessionMetaCard } from '../workout/SessionMetaCard'
import { reorderFromDragEnd } from '../workout/dragReorder'
import type { PickedExercise } from '../programs/ExercisePicker'

export function ClimbingLogPage() {
  const nav = useNavigate()
  const location = useLocation()
  const programLinked = Boolean((location.state as { programLinked?: boolean } | null)?.programLinked)
  const { user } = useAuth()
  const { data: profile, isLoading: profileLoading } = useProfile(user?.id)
  // Only program-linked mode consults the active bundle (for the guard + advance plan). Ad-hoc
  // never reads it. The query stays disabled until user.id is known.
  const { data: bundle } = useActiveWorkout(user?.id)
  const logClimbing = useLogClimbing()
  // The in-progress draft lives in a persisted store (tt-climbing-draft), so a half-entered
  // session survives exiting/backgrounding the app or a mid-entry reload — resuming where the
  // user left off, the same as the strength workout screen. Cleared on a successful save.
  const entries = useClimbingDraft((s) => s.entries)
  const notes = useClimbingDraft((s) => s.notes)
  const date = useClimbingDraft((s) => s.date)
  const setNotes = useClimbingDraft((s) => s.setNotes)
  const setDate = useClimbingDraft((s) => s.setDate)
  const ensureStarted = useClimbingDraft((s) => s.ensureStarted)
  const resetDraft = useClimbingDraft((s) => s.reset)
  const [error, setError] = useState<string | null>(null)
  const gameBefore = useGameBefore()
  const [saved, setSaved] = useState<(SavedMark & { doneTo: string; pr: { newMax: number; prevMax: number | null } | null }) | null>(null)
  const [countAsDay, setCountAsDay] = useState(true)
  const [logMenuOpen, setLogMenuOpen] = useState(false)

  // A mixed day: exercises can be added right here as their own cards alongside the climbing
  // grades, backed by the SAME off-program session store the Workout screen uses (so "+ Log →
  // Strength workout" and this inline add-exercise affordance are always looking at one shared
  // draft, never two divergent ones). Only engaged while that store holds no OTHER (prescribed,
  // non-adhoc) session in progress — a real program workout is left alone; resume it on /workout
  // instead of trying to splice unrelated logic in here.
  const sessionStatus = useSessionStore((s) => s.status)
  const sessionAdhoc = useSessionStore((s) => s.adhoc)
  const sessionExercises = useSessionStore((s) => s.exercises)
  const sessionClientId = useSessionStore((s) => s.clientId)
  const sessionStartedAt = useSessionStore((s) => s.startedAt)
  const sessionLastActivityAt = useSessionStore((s) => s.lastActivityAt)
  const sessionNotes = useSessionStore((s) => s.notes)
  const sessionBodyWeight = useSessionStore((s) => s.bodyWeight)
  const startAdHocSession = useSessionStore((s) => s.startAdHoc)
  const addExercise = useSessionStore((s) => s.addExercise)
  const insertExerciseAt = useSessionStore((s) => s.insertExerciseAt)
  const removeExercise = useSessionStore((s) => s.removeExercise)
  const replaceExercise = useSessionStore((s) => s.replaceExercise)
  const reorderExercises = useSessionStore((s) => s.reorderExercises)
  const resetSession = useSessionStore((s) => s.reset)
  const saveWorkout = useSaveWorkout()
  const [exSheet, setExSheet] = useState<{ mode: 'add'; index?: number } | { mode: 'replace'; exIdx: number } | null>(null)

  const otherSessionInProgress = sessionStatus === 'active' && !sessionAdhoc
  const hasExercises = sessionStatus === 'active' && sessionAdhoc && sessionExercises.length > 0

  const exerciseSensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 8 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 200, tolerance: 8 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  )

  // Mint the idempotency key on mount (idempotent — keeps an existing draft's key).
  useEffect(() => { ensureStarted() }, [ensureStarted])

  function handleExerciseDragEnd(event: DragEndEvent) {
    const move = reorderFromDragEnd(sessionExercises.map((e) => e.id), event.active.id, event.over?.id ?? null)
    if (move) reorderExercises(move.from, move.to)
  }

  function openAddExercise() {
    if (sessionStatus !== 'active') {
      startAdHocSession({ clientId: crypto.randomUUID(), startedAt: new Date().toISOString() })
    }
    setExSheet({ mode: 'add' })
  }

  function handleExercisePick(pick: PickedExercise) {
    if (!exSheet) return
    if (exSheet.mode === 'add') {
      if (exSheet.index !== undefined) insertExerciseAt(exSheet.index, pick)
      else addExercise(pick)
    } else {
      replaceExercise(exSheet.exIdx, pick)
    }
    setExSheet(null)
  }

  /** Resolves/mints exercise ids and saves the inline exercise cards as their own ad-hoc
   *  strength session (same day/date as the climbing log), then clears that session's draft.
   *  Mirrors the ad-hoc branch of WorkoutPage's save flow — no program/cursor/progression,
   *  since exercises added here are never tied to a prescribed program day. */
  async function saveInlineExercises(): Promise<string | undefined> {
    if (!user || !sessionClientId) return
    const needsResolve = sessionExercises
      .filter((ex) => ex.adhoc || !ex.exerciseId)
      .map((ex) => ({ name: ex.exerciseName, kind: ex.kind }))
    const resolvedByName = needsResolve.length > 0 ? await resolveExercisesByName(needsResolve, user.id) : {}

    const sets: WorkoutSetInput[] = []
    let orderIndex = 0
    for (const exercise of sessionExercises) {
      const resolvedId = exercise.exerciseId ?? resolvedByName[exercise.exerciseName] ?? null
      if (resolvedId == null) continue // unreachable in normal use — resolveExercisesByName mints-or-throws
      exercise.sets.forEach((set, setIdx) => {
        const shaped = shapeSetForSave(exercise.inputType, set)
        if (shaped == null) return // nothing typed for this set — nothing to save
        sets.push({
          exercise_id: resolvedId,
          set_number: setIdx + 1,
          weight: shaped.weight,
          reps: shaped.reps,
          duration_seconds: shaped.durationSeconds,
          rpe: set.rpe ?? null,
          is_warmup: set.isWarmup ?? false,
          order_index: orderIndex++,
          prescription_index: set.prescriptionIndex ?? null,
        })
      })
    }
    if (sets.length === 0) {
      resetSession() // added card(s) but nothing was typed in — nothing to save, clear the empty draft
      return
    }

    // The same rules as the workout screen: a draft left open for days never gets a 40-hour duration.
    const finish = planFinish(sessionExercises, sessionStartedAt, sessionLastActivityAt ?? null, new Date())
    const session: WorkoutSessionInput = {
      discipline: 'strength',
      session_type: 'Ad-hoc workout',
      date,
      program_variant: null,
      program_week: null,
      status: 'completed',
      notes: sessionNotes.trim() || null,
      body_weight: sessionBodyWeight,
      ...(sessionStartedAt && finish.date === date
        ? { duration_minutes: finish.durationMinutes, start_time: sessionStartedAt, end_time: finish.endTime }
        : {}),
    }

    const { sessionId } = await saveWorkout.mutateAsync({ clientId: sessionClientId, session, sets, adhoc: true })
    resetSession()
    return sessionId
  }

  const climbingEnabled = (profile?.enabled_disciplines ?? []).includes('climbing')
  // A program-linked launch is authorized by the program itself, so skip the enabled-disciplines redirect.
  if (!programLinked && !profileLoading && profile && !climbingEnabled) return <Navigate to="/" replace />

  // In program-linked mode Save waits for the bundle to resolve (there must be a cursor to snapshot).
  const bundleResolving = programLinked && !bundle

  const payload = normalizeClimbingEntries(
    GRADES.map((g) => ({
      grade: formatVGrade(g),
      attempts: entries[g]?.attempts ?? 0,
      sends: entries[g]?.sends ?? 0,
      repeatAttempts: entries[g]?.repeatAttempts ?? 0,
      repeatSends: entries[g]?.repeatSends ?? 0,
    })),
  )
  const valid = payload.length > 0

  // Logged from the + menu on a climbing day: this is that day's session unless the user says no.
  const day = programDayOf(bundle, 'climbing')
  const offerDay = !programLinked && !!day && date === localDateString()
  const counts = programLinked || (offerDay && countAsDay)

  async function handleSave() {
    if (!valid && !hasExercises) {
      setError('Log at least one attempt or send, or add an exercise, before saving.')
      return
    }
    setError(null)
    // Where Done leads: Home when the program moves on (so the next day shows), else History. Decided
    // now, because once saved the program's current day is already the next one.
    const doneTo = counts ? '/' : '/history'

    let sessionId: string | undefined
    if (hasExercises) {
      try {
        sessionId = await saveInlineExercises()
      } catch (err) {
        setError((err as Error).message || 'Could not save your exercises. Please try again.')
        return
      }
    }

    if (!valid) {
      setSaved({ before: gameBefore, savedAt: Date.now(), sessionId, doneTo, pr: null })
      return
    }

    // One snapshot at Save-press, so the guard and the plan can never disagree. If the cursor moved
    // on to a non-climbing day, this is logged without advancing.
    const advance = counts ? planDayAdvance(bundle, 'climbing') : undefined

    const clientId = ensureStarted()
    logClimbing.mutate(
      { clientId, date, notes: notes.trim() || null, sends: payload, nextCursor: advance?.nextCursor, lastAdvanceKey: advance?.lastAdvanceKey, trainingMaxUpdates: advance?.trainingMaxUpdates },
      {
        onSuccess: (res) => {
          // Clear the persisted draft first so the next log starts blank and a killed-app-then-
          // reopen can't resurrect an already-saved session. The saved screen has its own state.
          resetDraft()
          setSaved({ before: gameBefore, savedAt: Date.now(), sessionId, doneTo, pr: res.newMaxGrade != null ? { newMax: res.newMaxGrade, prevMax: res.previousMaxGrade } : null })
        },
        onError: () => setError('Could not save. Please try again.'),
      },
    )
  }

  if (saved) {
    return (
      <SavedScreen
        title={saved.pr ? `New max grade: V${saved.pr.newMax}!` : 'Climbing saved'}
        detail={saved.pr?.prevMax != null ? `Up from V${saved.pr.prevMax}.` : undefined}
        saved={saved}
        doneTo={saved.doneTo}
      />
    )
  }

  return (
    <AppShell
      title="Log climbing"
      onBack={() => nav('/')}
      right={
        <button
          type="button"
          aria-label="Log another session"
          onClick={() => setLogMenuOpen(true)}
          className="flex h-9 w-9 items-center justify-center rounded-lg border border-border bg-surface text-xl font-semibold text-text"
        >
          +
        </button>
      }
    >
      <div className="space-y-4">
        <GradeLogger />

        <Card className="space-y-3">
          <p className="text-sm text-muted">Exercises</p>
          {otherSessionInProgress ? (
            <div className="space-y-2">
              <p className="text-sm text-muted">A workout is already in progress — resume it to add exercises there.</p>
              <Button variant="secondary" fullWidth onClick={() => nav('/workout')}>
                Resume workout
              </Button>
            </div>
          ) : (
            <>
              {sessionExercises.length > 0 ? (
                <DndContext sensors={exerciseSensors} collisionDetection={closestCenter} onDragEnd={handleExerciseDragEnd}>
                  <SortableContext items={sessionExercises.map((e) => e.id)} strategy={verticalListSortingStrategy}>
                    <div className="space-y-2">
                      {sessionExercises.map((exercise, exIdx) => (
                        <ExerciseCard
                          key={exercise.id}
                          exIdx={exIdx}
                          exercise={exercise}
                          exerciseId={exercise.exerciseId}
                          onRemove={() => removeExercise(exIdx)}
                          onReplace={() => setExSheet({ mode: 'replace', exIdx })}
                        />
                      ))}
                    </div>
                  </SortableContext>
                </DndContext>
              ) : null}
              <Button variant="secondary" fullWidth onClick={openAddExercise}>
                + Add exercise
              </Button>
              {hasExercises ? <SessionMetaCard /> : null}
            </>
          )}
        </Card>

        <Card className="space-y-4">
          <DateField value={date} onChange={setDate} hint={valid && date !== localDateString() ? 'These climbs are from another day. Change the date if that is wrong.' : undefined} />
          {offerDay ? <ProgramDayCheckbox dayName={day.name} checked={countAsDay} onChange={setCountAsDay} /> : null}
          <Textarea label="Notes (optional)" value={notes} onChange={setNotes} rows={3} />
        </Card>
        {error ? <p role="alert" className="text-sm text-danger">{error}</p> : null}
        <OfflineNote show={logClimbing.isPaused || saveWorkout.isPaused} />
        <Button
          fullWidth
          onClick={handleSave}
          disabled={(!valid && !hasExercises) || logClimbing.isPending || saveWorkout.isPending || bundleResolving || !isLoggableDate(date)}
        >
          {logClimbing.isPending || saveWorkout.isPending ? 'Saving…' : 'Save'}
        </Button>
      </div>
      <LogMenuSheet open={logMenuOpen} onClose={() => setLogMenuOpen(false)} exclude={['climbing', 'strength']} />
      {exSheet ? <ExercisePickerSheet onPick={handleExercisePick} onClose={() => setExSheet(null)} /> : null}
    </AppShell>
  )
}
