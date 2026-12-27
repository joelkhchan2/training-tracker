import { useNavigate } from 'react-router-dom'
import { Card } from '../../components/ui/Card'
import { formatDay, type ExerciseProgress } from '../../domain'
import { usePrefs } from '../settings/usePrefs'
import { exercisePath, measureLabel, setText, valueText } from './progressFormat'

/** One exercise's record: best set, what it is worth and when, plus where it is now. */
export function ExerciseRow({ e, today }: { e: ExerciseProgress; today: string }) {
  const nav = useNavigate()
  const unit = usePrefs(s => s.weightUnit)
  const comparable = e.measure !== 'load' || e.estimates1rm
  // For reps and holds the set says it all; for weights the estimate adds something.
  const worth = comparable && (e.measure === 'load' || e.measure === 'added') ? `${measureLabel(e)} ${valueText(e.measure, e.best.value, unit)}` : null
  const pct = e.recent != null && e.best.value > 0 ? Math.round((e.recent / e.best.value) * 100) : null
  return (
    <button type="button" onClick={() => nav(exercisePath(e.key))} className="block w-full text-left">
      <Card className="space-y-1">
        <div className="flex items-baseline justify-between gap-3">
          <p className="min-w-0 font-medium text-text">{e.name}</p>
          <p className="shrink-0 font-semibold text-text">{setText(e.best, e.measure, unit)}</p>
        </div>
        <div className="flex items-baseline justify-between gap-3 text-sm text-muted">
          <p className="min-w-0">{[worth, formatDay(e.best.date, today)].filter(Boolean).join(' · ')}</p>
          <p className="shrink-0">{pct == null ? `last ${formatDay(e.lastDate, today)}` : pct >= 100 ? 'at your best' : `now ${pct}%`}</p>
        </div>
      </Card>
    </button>
  )
}
