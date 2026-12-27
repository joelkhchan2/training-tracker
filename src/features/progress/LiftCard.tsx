import { useNavigate } from 'react-router-dom'
import { Card } from '../../components/ui/Card'
import { bodyWeightAt, formatDay, strengthStanding, TREND_DAYS, type ExerciseProgress } from '../../domain'
import { addDays } from '../../domain/game'
import type { Training } from '../../data/training'
import { Sparkline } from '../workout/Sparkline'
import { usePrefs } from '../settings/usePrefs'
import { changeText, exercisePath, measureLabel, setText, valueText, weightText } from './progressFormat'
import { STANDARD_LIFT } from './standards'

/** A main lift: where it is now, which way it is going, its best ever and the next strength level.
 *  `plain` is the header of its own page: no link and no small chart. */
export function LiftCard({ e, training, plain = false }: { e: ExerciseProgress; training: Training; plain?: boolean }) {
  const nav = useNavigate()
  const unit = usePrefs(s => s.weightUnit)
  const now = e.recent
  const bw = bodyWeightAt(training.bodyWeights, training.today)
  const standard = e.lift ? STANDARD_LIFT[e.lift] : undefined
  const standing = standard && now && bw ? strengthStanding(now, bw, standard) : null
  const atBest = now != null && now >= e.best.value
  const showValue = e.estimates1rm || e.measure !== 'load'
  const best = showValue && (e.measure === 'load' || e.measure === 'added') ? `${valueText(e.measure, e.best.value, unit)} (${setText(e.best, e.measure, unit)}, ${formatDay(e.best.date, training.today)})` : `${setText(e.best, e.measure, unit)} (${formatDay(e.best.date, training.today)})`
  const card = (
      <Card className="space-y-2">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            {plain ? null : <p className="font-semibold text-text">{e.name}</p>}
            {now != null && showValue ? (
              <p className="text-sm text-muted"><span className="text-2xl font-bold text-text">{valueText(e.measure, now, unit)}</span> <span className="whitespace-nowrap">{measureLabel(e)}</span></p>
            ) : now != null || e.lastDate > addDays(training.today, -TREND_DAYS) ? (
              <p className="text-sm text-muted">Trained {e.sessionCount} time{e.sessionCount === 1 ? '' : 's'}, last on {formatDay(e.lastDate, training.today)}.</p>
            ) : (
              <p className="text-sm text-muted">Not trained in the last 8 weeks. Last on {formatDay(e.lastDate, training.today)}.</p>
            )}
          </div>
          {plain ? null : <Sparkline values={e.trend.slice(-24)} width={84} height={32} />}
        </div>
        {standing ? (
          <div className="space-y-1">
            <div className="flex justify-between gap-2 text-xs text-muted">
              <span className="font-semibold text-text">{standing.level}</span>
              <span>{standing.nextLevel && standing.nextWeight ? `${weightText(standing.nextWeight - Math.round(now as number), unit)} to ${standing.nextLevel}` : 'Top level'}</span>
            </div>
            <div className="h-1.5 rounded-full bg-border" aria-hidden="true"><div className="h-full rounded-full bg-accent" style={{ width: `${Math.max(2, standing.fraction * 100)}%` }} /></div>
          </div>
        ) : null}
        <p className="text-xs text-muted">
          {now != null && e.previous != null && showValue ? `${changeText(e.measure, e.previous, now, unit)} on the 8 weeks before · ` : ''}
          {atBest ? 'At your all-time best' : `Best ever ${best}`}
        </p>
      </Card>
  )
  return plain ? card : <button type="button" onClick={() => nav(exercisePath(e.key))} className="block w-full text-left">{card}</button>
}
