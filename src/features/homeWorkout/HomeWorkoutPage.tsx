import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { AppShell } from '../../components/ui/AppShell'
import { Card } from '../../components/ui/Card'
import { Button } from '../../components/ui/Button'
import { OfflineNote } from '../../components/ui/OfflineNote'
import { NumberField } from '../../components/ui/NumberField'
import { DateField } from '../../components/ui/DateField'
import { Textarea } from '../../components/ui/Textarea'
import { HOME_WORKOUT_SESSION_TYPE, isLoggableDate, localDateString } from '../../domain'
import { useAuth } from '../../lib/useAuth'
import { useSaveWorkout } from '../../data/mutations'
import type { WorkoutSessionInput, WorkoutSetInput } from '../../data/mutations'
import { resolveExercisesByName } from '../../data/resolveDraftExercises'
import { SavedScreen } from '../game/SavedScreen'
import { useGameBefore, type SavedMark } from '../game/useGameBefore'
import { useHomeWorkoutDraft } from './homeWorkoutDraftStore'

/** The home workout: its own screen and its own persisted draft, separate from the gym and
 *  climbing session. Untimed: reps are remembered on this device as they are entered, so sets
 *  can be done at any point in the day, and the session is logged once with Finish. */
export function HomeWorkoutPage() {
  const nav = useNavigate()
  const { user } = useAuth()
  const exercises = useHomeWorkoutDraft((s) => s.exercises)
  const date = useHomeWorkoutDraft((s) => s.date)
  const notes = useHomeWorkoutDraft((s) => s.notes)
  const setReps = useHomeWorkoutDraft((s) => s.setReps)
  const addSet = useHomeWorkoutDraft((s) => s.addSet)
  const removeSet = useHomeWorkoutDraft((s) => s.removeSet)
  const setDate = useHomeWorkoutDraft((s) => s.setDate)
  const setNotes = useHomeWorkoutDraft((s) => s.setNotes)
  const ensureStarted = useHomeWorkoutDraft((s) => s.ensureStarted)
  const resetDraft = useHomeWorkoutDraft((s) => s.reset)
  const saveWorkout = useSaveWorkout()
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const gameBefore = useGameBefore()
  const [saved, setSaved] = useState<SavedMark | null>(null)

  useEffect(() => { ensureStarted() }, [ensureStarted])

  const loggedSets = exercises.reduce((n, ex) => n + ex.reps.filter((r) => r > 0).length, 0)

  async function handleFinish() {
    if (!user || loggedSets === 0) return
    setError(null)
    setSaving(true)
    try {
      const done = exercises.filter((ex) => ex.reps.some((r) => r > 0))
      const ids = await resolveExercisesByName(done.map((ex) => ({ name: ex.exerciseName, kind: ex.kind })), user.id)
      const sets: WorkoutSetInput[] = []
      let orderIndex = 0
      for (const ex of done) {
        const exerciseId = ids[ex.exerciseName]
        if (!exerciseId) continue // resolveExercisesByName mints-or-throws; unreachable in practice
        let setNumber = 0
        for (const reps of ex.reps) {
          if (reps <= 0) continue
          sets.push({
            exercise_id: exerciseId,
            set_number: ++setNumber,
            weight: null,
            reps,
            duration_seconds: null,
            rpe: null,
            is_warmup: false,
            order_index: orderIndex++,
          })
        }
      }
      // No start/end time or duration: the sets are spread across the day.
      const session: WorkoutSessionInput = {
        discipline: 'strength',
        session_type: HOME_WORKOUT_SESSION_TYPE,
        date,
        program_variant: null,
        program_week: null,
        status: 'completed',
        notes: notes.trim() || null,
      }
      const { sessionId } = await saveWorkout.mutateAsync({ clientId: ensureStarted(), session, sets, adhoc: true })
      resetDraft()
      setSaved({ before: gameBefore, savedAt: Date.now(), sessionId })
    } catch (err) {
      setError((err as Error).message || 'Could not save. Please try again.')
    } finally {
      setSaving(false)
    }
  }

  if (saved) return <SavedScreen title="Home workout saved" saved={saved} doneTo="/history" />

  return (
    <AppShell title="Home workout" onBack={() => nav('/')}>
      <div className="space-y-4">
        <p className="text-sm text-muted">
          Reps are kept on this device as you enter them, so log each set whenever you do it and tap
          Finish at the end of the day.
        </p>
        {exercises.map((ex, exIdx) => (
          <Card key={ex.exerciseName} className="space-y-3">
            <p className="font-semibold text-text">{ex.exerciseName}</p>
            {ex.reps.map((reps, setIdx) => (
              <div key={setIdx} className="flex items-end gap-2">
                <span className="w-12 shrink-0 pb-3 text-sm text-muted">Set {setIdx + 1}</span>
                <NumberField
                  className="flex-1"
                  label={`${ex.exerciseName} set ${setIdx + 1} reps`}
                  labelClassName="sr-only"
                  value={reps}
                  onChange={(v) => setReps(exIdx, setIdx, v)}
                  min={0}
                  integer
                  compact
                />
                {ex.reps.length > 1 ? (
                  <button
                    type="button"
                    aria-label={`Remove ${ex.exerciseName} set ${setIdx + 1}`}
                    onClick={() => removeSet(exIdx, setIdx)}
                    className="h-10 w-8 shrink-0 text-lg text-muted hover:text-text"
                  >
                    ×
                  </button>
                ) : null}
              </div>
            ))}
            <Button variant="secondary" fullWidth onClick={() => addSet(exIdx)}>
              + Add set
            </Button>
          </Card>
        ))}
        <Card className="space-y-4">
          <DateField value={date} onChange={setDate} hint={loggedSets > 0 && date !== localDateString() ? 'These sets are from another day. Change the date if that is wrong.' : undefined} />
          <Textarea label="Notes (optional)" value={notes} onChange={setNotes} rows={2} />
        </Card>
        {error ? <p role="alert" className="text-sm text-danger">{error}</p> : null}
        <OfflineNote show={saveWorkout.isPaused} />
        <Button fullWidth onClick={handleFinish} disabled={loggedSets === 0 || saving || !isLoggableDate(date)}>
          {saving ? 'Saving…' : 'Finish'}
        </Button>
      </div>
    </AppShell>
  )
}
