import { useNavigate } from 'react-router-dom'
import { Card } from '../../components/ui/Card'
import { TrendChart } from '../../components/ui/TrendChart'
import type { Training } from '../../data/training'
import { followedLifts, toDisplayWeight } from '../../domain'
import { usePrefs } from '../settings/usePrefs'
import { LiftCard } from './LiftCard'
import { unitScale, weightText } from './progressFormat'

export function StrengthTab({ training }: { training: Training }) {
  const nav = useNavigate()
  const unit = usePrefs(s => s.weightUnit)
  const { main: lifts, also } = followedLifts(training.exercises, training.today)
  const { weeklySets, bodyWeights } = training
  const max = Math.max(1, ...weeklySets.map(g => Math.max(g.perWeek, g.previousPerWeek)))
  const trained = weeklySets.some(g => g.perWeek > 0 || g.previousPerWeek > 0)
  return (
    <div className="space-y-6">
      <section className="space-y-3">
        <h2 className="text-lg font-semibold text-text">Main lifts</h2>
        {lifts.length > 0 ? lifts.map(e => <LiftCard key={e.key} e={e} training={training} />)
          : <Card><p className="text-muted">Log squat, bench, deadlift, overhead press or pull-ups to follow them here.</p></Card>}
        {lifts.length > 0 ? <p className="text-xs text-muted">Now means your best estimate from the last 8 weeks. Levels compare it with your body weight. Tap a lift for its full history.</p> : null}
      </section>

      {also.length > 0 ? (
        <section className="space-y-3">
          <h2 className="text-lg font-semibold text-text">Most trained lately</h2>
          {also.map(e => <LiftCard key={e.key} e={e} training={training} />)}
        </section>
      ) : null}

      {trained ? (
        <section className="space-y-3">
          <h2 className="text-lg font-semibold text-text">Sets per week</h2>
          <Card className="space-y-3">
            <ul className="space-y-3">
              {weeklySets.map(g => (
                <li key={g.group} className="flex items-center gap-3">
                  <span className="w-20 shrink-0 text-sm font-medium text-text">{g.group}</span>
                  <div className="min-w-0 flex-1 space-y-1" aria-hidden="true">
                    <div className="h-3 rounded-r bg-accent" style={{ width: `${(g.perWeek / max) * 100}%`, minWidth: g.perWeek > 0 ? 4 : 0 }} />
                    <div className="h-1.5 rounded-r bg-muted opacity-60" style={{ width: `${(g.previousPerWeek / max) * 100}%` }} />
                  </div>
                  <span className="w-16 shrink-0 text-right text-xs text-muted"><span className="block text-sm font-semibold text-text">{fmt(g.perWeek)}</span>was {fmt(g.previousPerWeek)}</span>
                </li>
              ))}
            </ul>
            <p className="text-xs text-muted">Working sets a week over the last 4 weeks. Thin bar: the 4 weeks before. Each exercise counts for its main muscle only.</p>
          </Card>
        </section>
      ) : null}

      {bodyWeights.length > 1 ? (
        <section className="space-y-3">
          <h2 className="text-lg font-semibold text-text">Body weight</h2>
          <Card>
            <TrendChart label="Body weight over time" bests={false} scale={unitScale(unit)} format={v => weightText(v, unit)} tick={v => String(Math.round(toDisplayWeight(v, unit) * 10) / 10)}
              points={bodyWeights.map(p => ({ date: p.date, value: p.weight }))} />
          </Card>
        </section>
      ) : null}

      <section className="space-y-3">
        <h2 className="text-lg font-semibold text-text">Tools</h2>
        <button type="button" onClick={() => nav('/progress/calculator')} className="block w-full text-left">
          <Card>
            <p className="font-medium text-text">1RM Calculator</p>
            <p className="text-sm text-muted">Estimate your one-rep max and training loads</p>
          </Card>
        </button>
      </section>
    </div>
  )
}

const fmt = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1))
