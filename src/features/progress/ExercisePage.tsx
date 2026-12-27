import { useNavigate, useParams } from 'react-router-dom'
import { AppShell } from '../../components/ui/AppShell'
import { Card } from '../../components/ui/Card'
import { TrendChart } from '../../components/ui/TrendChart'
import { useTraining, type Training } from '../../data/training'
import { formatDay, formatDuration, toDisplayWeight, type ExerciseProgress } from '../../domain'
import { useAuth } from '../../lib/useAuth'
import { usePrefs } from '../settings/usePrefs'
import { LiftCard } from './LiftCard'
import { MergeExercise } from './MergeExercise'
import { BestBadge } from './NewBest'
import { measureLabel, setText, unitScale, valueText, weightText } from './progressFormat'

const SHOWN = 20

export function ExercisePage() {
  const { key } = useParams()
  const nav = useNavigate()
  const { user } = useAuth()
  const { training, isLoading } = useTraining(user?.id)
  const e = training?.exercises.find(x => x.key === key)
  return (
    <AppShell title={e?.name ?? 'Exercise'} onBack={() => nav(-1)}>
      {training && e ? <Detail e={e} training={training} />
        : isLoading ? <p className="text-muted">Loading…</p>
        : <Card><p className="text-muted">No history for this exercise yet.</p></Card>}
    </AppShell>
  )
}

function Detail({ e, training }: { e: ExerciseProgress; training: Training }) {
  const nav = useNavigate()
  const unit = usePrefs(s => s.weightUnit)
  const { today, records } = training
  const sessions = [...e.sessions].reverse()
  const facts: [string, string, string][] = [
    ['Best set', setText(e.best, e.measure, unit), formatDay(e.best.date, today)],
    ...(e.heaviest && e.heaviest.date !== e.best.date ? [['Heaviest', setText(e.heaviest, e.measure, unit), formatDay(e.heaviest.date, today)] as [string, string, string]] : []),
    ...(e.bestReps && e.measure !== 'reps' ? [['Most reps, body weight', `${e.bestReps.reps} reps`, formatDay(e.bestReps.date, today)] as [string, string, string]] : []),
    ...(e.bestHold && e.measure !== 'hold' ? [['Longest hold', formatDuration(e.bestHold.seconds ?? 0), formatDay(e.bestHold.date, today)] as [string, string, string]] : []),
  ]
  return (
    <div className="space-y-6">
      <LiftCard e={e} training={training} plain />
      {e.points.length > 1 ? (
        <Card className="space-y-2">
          <p className="text-xs text-muted">Line: your best over the 8 weeks up to each day ({measureLabel(e)}). Dots: single sessions, filled when a new best.</p>
          <TrendChart label={`${e.name}, ${measureLabel(e)}`} format={v => (e.estimates1rm || e.measure !== 'load' ? valueText(e.measure, v, unit) : `score ${Math.round(toDisplayWeight(v, unit))}`)}
            tick={v => (e.measure === 'hold' ? formatDuration(v) : e.measure === 'reps' ? String(v) : String(Math.round(toDisplayWeight(v, unit))))}
            scale={e.measure === 'load' || e.measure === 'added' ? unitScale(unit) : 1}
            points={e.points.map((p, i) => ({ date: p.date, value: p.value, line: e.trend[i], detail: setText(p, e.measure, unit) }))} />
        </Card>
      ) : null}

      <section className="space-y-3">
        <h2 className="text-lg font-semibold text-text">Records</h2>
        <Card>
          <ul className="divide-y divide-border">
            {facts.map(([label, value, date]) => (
              <li key={label} className="flex flex-wrap items-baseline justify-between gap-x-3 py-2 text-sm">
                <span className="text-muted">{label}</span>
                <span className="ml-auto text-right"><span className="font-semibold text-text">{value}</span> <span className="text-muted">· {date}</span></span>
              </li>
            ))}
          </ul>
          {e.best.sessionId === '' ? <p className="pt-2 text-xs text-muted">Your best comes from a record kept before this log.</p> : null}
        </Card>
      </section>

      {e.repMaxes.length > 0 ? (
        <section className="space-y-3">
          <h2 className="text-lg font-semibold text-text">Heaviest for reps</h2>
          <Card>
            <ul className="grid grid-cols-3 gap-3">
              {e.repMaxes.map(r => (
                <li key={r.reps} className="text-center">
                  <p className="text-xs text-muted">{r.reps === 1 ? '1 rep' : `${r.reps}+ reps`}</p>
                  <p className="font-semibold text-text">{e.measure === 'added' ? '+' : ''}{weightText(r.weight, unit)}</p>
                  <p className="text-xs text-muted">{formatDay(r.date, today)}</p>
                </li>
              ))}
            </ul>
          </Card>
        </section>
      ) : null}

      <section className="space-y-3">
        <h2 className="text-lg font-semibold text-text">Sessions ({e.sessionCount})</h2>
        <Card>
          <ul className="divide-y divide-border">
            {sessions.slice(0, SHOWN).map(p => {
              const best = records.get(p.sessionId)?.some(r => r.key === e.key)
              return (
                <li key={p.sessionId}>
                  <button type="button" onClick={() => nav(`/history/${p.sessionId}`, { state: { fromExercise: true } })} className="flex min-h-11 w-full items-center justify-between gap-3 py-2 text-left text-sm">
                    <span className="text-muted">{formatDay(p.date, today)}</span>
                    <span className="text-right text-text">
                      {setText(p, e.measure, unit)}
                      {best ? <BestBadge className="ml-2">Best</BestBadge> : null}
                    </span>
                  </button>
                </li>
              )
            })}
          </ul>
          {sessions.length > SHOWN ? <p className="pt-2 text-xs text-muted">The latest {SHOWN}. Older ones are in History.</p> : null}
        </Card>
      </section>

      <MergeExercise key={e.key} e={e} />
    </div>
  )
}
