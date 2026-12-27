import { useState } from 'react'
import { Button } from '../../components/ui/Button'
import { Card } from '../../components/ui/Card'
import { CompactSelect } from '../../components/ui/CompactSelect'
import { NumberField } from '../../components/ui/NumberField'
import { exerciseKey, HOME_MAX_EXERCISES, HOME_MAX_SETS, type HomeWorkoutItem } from '../../domain'
import type { PickedExercise } from '../programs/ExercisePicker'
import { usePrefs } from '../settings/usePrefs'
import { ExercisePickerSheet } from '../workout/ExercisePickerSheet'

const COUNTS = [{ value: 'reps', label: 'Count reps' }, { value: 'time', label: 'Count seconds' }]
const ICON = 'h-11 w-10 shrink-0 text-lg text-muted hover:text-text disabled:opacity-30'

/** Editing the home list itself. Each change is saved as it is made and follows the account. */
export function EditHomeWorkout({ onDone }: { onDone: () => void }) {
  const list = usePrefs((s) => s.homeWorkout)
  const setList = usePrefs((s) => s.setHomeWorkout)
  const [picking, setPicking] = useState(false)
  const [note, setNote] = useState<string | null>(null)

  const patch = (i: number, p: Partial<HomeWorkoutItem>) => setList(list.map((item, k) => (k === i ? { ...item, ...p } : item)))
  function move(i: number, by: 1 | -1) {
    const next = [...list]
    ;[next[i], next[i + by]] = [next[i + by], next[i]]
    setList(next)
  }
  function add(pick: PickedExercise) {
    setPicking(false)
    if (list.some((item) => exerciseKey(item.exerciseName) === exerciseKey(pick.exerciseName))) {
      setNote(`${pick.exerciseName} is already in your list.`)
      return
    }
    setNote(null)
    setList([...list, { exerciseName: pick.exerciseName, kind: 'bodyweight', sets: 3, ...(pick.exerciseType === 'timed' ? { timed: true } : {}) }])
  }

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted">
        Changes save as you make them. Sets here have no weight: log weighted lifts with + and Strength workout.
      </p>
      {list.map((item, i) => (
        <Card key={exerciseKey(item.exerciseName)} className="space-y-2">
          <div className="flex items-center">
            <p className="min-w-0 flex-1 font-semibold text-text">{item.exerciseName}</p>
            <button type="button" className={ICON} aria-label={`Move ${item.exerciseName} up`} disabled={i === 0} onClick={() => move(i, -1)}>↑</button>
            <button type="button" className={ICON} aria-label={`Move ${item.exerciseName} down`} disabled={i === list.length - 1} onClick={() => move(i, 1)}>↓</button>
            <button type="button" className={ICON} aria-label={`Remove ${item.exerciseName}`} onClick={() => { setNote(null); setList(list.filter((_, k) => k !== i)) }}>×</button>
          </div>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <span className="text-sm text-muted">Sets</span>
            <NumberField className="min-w-44 flex-1" label={`${item.exerciseName} sets`} labelClassName="sr-only" value={item.sets} onChange={(sets) => patch(i, { sets })} min={1} max={HOME_MAX_SETS} integer compact />
            <CompactSelect ariaLabel={`How to count ${item.exerciseName}`} value={item.timed ? 'time' : 'reps'} onChange={(v) => patch(i, { timed: v === 'time' })} options={COUNTS} />
          </div>
        </Card>
      ))}
      {list.length === 0 ? <p className="text-sm text-muted">Your list is empty. Add the exercises you do at home.</p> : null}
      {note ? <p role="status" className="text-sm text-text">{note}</p> : null}
      <Button variant="secondary" fullWidth disabled={list.length >= HOME_MAX_EXERCISES} onClick={() => setPicking(true)}>+ Add exercise</Button>
      <Button fullWidth onClick={onDone}>Done</Button>
      {picking ? <ExercisePickerSheet onPick={add} onClose={() => setPicking(false)} /> : null}
    </div>
  )
}
