import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Button } from '../../components/ui/Button'
import { Card } from '../../components/ui/Card'
import { useExerciseCatalog } from '../../data/exerciseCatalog'
import { useMergeExercises } from '../../data/mergeExercises'
import { exerciseKey, findExercise, lookAlikes, type CatalogItem, type ExerciseProgress } from '../../domain'
import { useAuth } from '../../lib/useAuth'
import { ExercisePickerSheet } from '../workout/ExercisePickerSheet'

/** "Same exercise under two names": moves this exercise's history into another one. Logged exercises with
 *  nearly the same name are offered directly; the user decides, because "Leg Press" and "45° Leg Press"
 *  can be one machine or two. */
export function MergeExercise({ e }: { e: ExerciseProgress }) {
  const nav = useNavigate()
  const { user } = useAuth()
  const { items } = useExerciseCatalog(user?.id)
  const merge = useMergeExercises()
  const [picking, setPicking] = useState(false)
  const [into, setInto] = useState<CatalogItem | null>(null)
  const from = findExercise(items, null, e.name)
  if (!from) return null
  const alike = lookAlikes(from, items)
  const sessions = `${e.sessionCount} ${e.sessionCount === 1 ? 'session' : 'sessions'}`

  function choose(item: CatalogItem | null) {
    setPicking(false)
    merge.reset()
    if (item && item.id !== from?.id) setInto(item)
  }

  return (
    <section className="space-y-3">
      <h2 className="text-lg font-semibold text-text">Logged under two names?</h2>
      <Card className="space-y-3">
        {into ? (
          <div className="space-y-3" role="group" aria-label="Confirm merge">
            <p className="text-text">Move {sessions} of <span className="font-semibold">{e.name}</span> into <span className="font-semibold">{into.name}</span>?</p>
            <p className="text-sm text-muted">Dates, weights and reps stay as they are. Records and charts are worked out again from both together, and program days that use {e.name} will show {into.name}. This cannot be undone.</p>
            {merge.isError ? <p role="alert" className="text-sm text-danger">The merge was not saved. Check your connection and try again.</p> : null}
            <div className="flex gap-2">
              <Button type="button" variant="secondary" className="flex-1" disabled={merge.isPending} onClick={() => setInto(null)}>Keep separate</Button>
              <Button type="button" className="flex-1" disabled={merge.isPending}
                onClick={() => merge.mutate({ from, into }, { onSuccess: () => nav(`/progress/exercise/${encodeURIComponent(exerciseKey(into.name))}`, { replace: true }) })}>
                {merge.isPending ? 'Merging…' : 'Merge'}
              </Button>
            </div>
          </div>
        ) : (
          <>
            <p className="text-sm text-muted">{alike.length > 0 ? 'You also log something with nearly the same name. If it is the same exercise, merge them so the progress is in one place.' : 'If you also log this under another name, merge them so the progress is in one place.'}</p>
            {alike.map(i => <Button key={i.id} type="button" variant="secondary" size="sm" fullWidth onClick={() => choose(i)}>Merge into {i.name}</Button>)}
            <Button type="button" variant="secondary" size="sm" fullWidth onClick={() => setPicking(true)}>{alike.length > 0 ? 'Another exercise' : 'Merge into another exercise'}</Button>
          </>
        )}
      </Card>
      {picking ? <ExercisePickerSheet similarTo={{ id: from.id, name: from.name }} onPick={p => choose(items.find(i => i.id === p.exerciseId) ?? null)} onClose={() => setPicking(false)} /> : null}
    </section>
  )
}
