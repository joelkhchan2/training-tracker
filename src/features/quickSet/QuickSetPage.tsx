import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { AppShell } from '../../components/ui/AppShell'
import { Button } from '../../components/ui/Button'
import { Card } from '../../components/ui/Card'
import { DurationField } from '../../components/ui/DurationField'
import { NumberField } from '../../components/ui/NumberField'
import { OfflineNote } from '../../components/ui/OfflineNote'
import { WeightField } from '../../components/ui/WeightField'
import { useGame } from '../../data/game'
import { asDetailSet, lastSetOf, useAddQuickSet, useQuickSets, useRemoveQuickSet, type QuickSetValues } from '../../data/quickSets'
import { formatSet } from '../../data/sessionDetail'
import { localDateString } from '../../domain'
import { useAuth } from '../../lib/useAuth'
import { useToday } from '../../lib/useToday'
import { ExercisePicker, type PickedExercise } from '../programs/ExercisePicker'
import { usePrefs } from '../settings/usePrefs'
import { defaultInputType, type ExerciseInputType } from '../workout/sessionStore'

/** One set, saved on its own: pick the exercise, check the numbers, save. The day's sets are kept
 *  together as one "Quick sets" entry in History, and count for quests, records and volume. */
export function QuickSetPage() {
  const nav = useNavigate()
  const { user } = useAuth()
  const today = useToday()
  const unit = usePrefs((s) => s.weightUnit)
  const gameOn = usePrefs((s) => s.gameEnabled)
  const { snapshot, data } = useGame(user?.id)
  const { data: sets = [] } = useQuickSets(user?.id, today)
  const remove = useRemoveQuickSet(user?.id)
  const [picked, setPicked] = useState<PickedExercise | null>(null)
  const quests = (gameOn ? snapshot?.dailyQuests ?? [] : []).filter((q) => q.key !== 'steps10k')

  return (
    <AppShell title="Quick set" onBack={() => (picked ? setPicked(null) : nav('/'))}>
      <div className="space-y-4">
        {picked ? (
          <SetForm key={picked.exerciseName} picked={picked} last={lastSetOf(data, picked.exerciseName)} onChange={() => setPicked(null)} />
        ) : null}
        {sets.length > 0 ? (
          <Card className="space-y-2">
            <h2 className="font-semibold text-text">Added today</h2>
            <ul className="space-y-1">
              {sets.map((s) => (
                <li key={s.id} className="flex items-center gap-2 text-sm">
                  <span className="min-w-0 flex-1 text-text">{s.exerciseName}</span>
                  <span className="shrink-0 tabular-nums text-muted">{formatSet(asDetailSet(s), unit)}</span>
                  <button type="button" aria-label={`Remove ${s.exerciseName} ${formatSet(asDetailSet(s), unit)}`} disabled={remove.isPending}
                    className="h-11 w-11 shrink-0 text-lg text-muted hover:text-text" onClick={() => remove.mutate({ id: s.id, date: today })}>×</button>
                </li>
              ))}
            </ul>
            {remove.isError ? <p role="alert" className="text-sm text-danger">Could not remove that set. Please try again.</p> : null}
            {quests.length > 0 ? <p className="text-sm text-muted">Daily quests: {quests.map((q) => `${q.label} ${q.done ? 'done' : `(${q.target}) to do`}`).join(', ')}.</p> : null}
          </Card>
        ) : null}
        {picked ? null : (
          <>
            {sets.length === 0 ? <p className="text-sm text-muted">Pick an exercise and save one set, at any time of day. No workout to start or finish.</p> : null}
            <ExercisePicker onPick={setPicked} />
          </>
        )}
      </div>
    </AppShell>
  )
}

function SetForm({ picked, last, onChange }: { picked: PickedExercise; last: QuickSetValues | null; onChange: () => void }) {
  const { user } = useAuth()
  const add = useAddQuickSet(user?.id)
  const unit = usePrefs((s) => s.weightUnit)
  const [type, setType] = useState<ExerciseInputType>(() => defaultInputType(picked.exerciseType, picked.kind))
  const [weight, setWeight] = useState(last?.weight ?? 0)
  const [reps, setReps] = useState(last?.reps ?? 0)
  const [seconds, setSeconds] = useState<number | null>(last?.durationSeconds ?? null)
  const [saved, setSaved] = useState<string | null>(null)
  // Kept until the set is saved, so trying again after an error cannot add it twice.
  const [id, setId] = useState(() => crypto.randomUUID())
  const withWeight = type === 'weighted' || type === 'weighted_time'
  const held = type === 'timed' || type === 'weighted_time'
  const values: QuickSetValues = { weight: withWeight && weight > 0 ? weight : null, reps: held ? null : reps, durationSeconds: held ? seconds : null }

  function save() {
    setSaved(null)
    const at = new Date()
    add.mutate({ id, exercise: picked, at, ...values }, {
      onSuccess: () => {
        setSaved(`Saved: ${formatSet(asDetailSet(values), unit)}${localDateString(at) === localDateString() ? '' : ', for yesterday'}`)
        setId(crypto.randomUUID())
      },
    })
  }

  return (
    <Card className="space-y-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-lg font-semibold text-text">{picked.exerciseName}</h2>
          {last ? <p className="text-sm text-muted">Last set: {formatSet(asDetailSet(last), unit)}</p> : null}
        </div>
        <Button variant="secondary" size="sm" onClick={onChange}>Change</Button>
      </div>
      <div className="grid grid-cols-1 gap-3">
        {withWeight ? <WeightField label="Weight" valueLb={weight} onChangeLb={setWeight} stepLb={5} /> : null}
        {held ? <DurationField label="Time held" valueSeconds={seconds} onChange={setSeconds} /> : <NumberField label="Reps" value={reps} onChange={setReps} min={0} integer />}
      </div>
      {withWeight ? null : (
        <button type="button" className="min-h-11 text-sm text-accent underline" onClick={() => setType(held ? 'weighted_time' : 'weighted')}>Add weight</button>
      )}
      {add.isError ? <p role="alert" className="text-sm text-danger">{add.error.message || 'Could not save. Please try again.'}</p> : null}
      <OfflineNote show={add.isPaused} />
      <Button fullWidth disabled={add.isPending || !(held ? (seconds ?? 0) > 0 : reps > 0)} onClick={save}>{add.isPending ? 'Saving…' : saved ? 'Save another set' : 'Save set'}</Button>
      <p role="status" className="text-center text-sm font-medium text-accent">{saved}</p>
    </Card>
  )
}
