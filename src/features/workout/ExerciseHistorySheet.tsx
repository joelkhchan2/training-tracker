import { useAuth } from '../../lib/useAuth'
import { useExerciseHistory } from '../../data/exerciseHistory'
import { Sparkline } from './Sparkline'
import { formatDay, formatDuration, formatWeight } from '../../domain'
import type { ExerciseHistorySession } from '../../data/exerciseHistory'
import type { WeightUnit } from '../../domain'
import { usePrefs } from '../settings/usePrefs'

export interface ExerciseHistorySheetProps {
  exerciseId: string
  exerciseName: string
  onClose: () => void
}

type HistorySet = ExerciseHistorySession['sets'][number]

function setLine(x: HistorySet, unit: WeightUnit): string {
  if (x.durationSeconds != null) return `${formatDuration(x.durationSeconds)}${x.weight ? ` +${formatWeight(x.weight, unit)}` : ''}`
  return x.weight != null ? `${formatWeight(x.weight, unit)}×${x.reps}` : `BW×${x.reps}`
}

/** The trend an exercise is judged by: e1RM when it is loaded, else its best set of reps or hold. */
function trendValue(s: ExerciseHistorySession): { kind: 'load' | 'reps' | 'hold'; value: number } {
  const work = s.sets.filter((x) => !x.isWarmup)
  const hold = Math.max(0, ...work.map((x) => x.durationSeconds ?? 0))
  if (hold > 0) return { kind: 'hold', value: hold }
  if (s.e1rm > 0) return { kind: 'load', value: s.e1rm }
  return { kind: 'reps', value: Math.max(0, ...work.map((x) => x.reps ?? 0)) }
}

function meta(s: ExerciseHistorySession, unit: WeightUnit): string {
  const t = trendValue(s)
  if (t.kind === 'hold') return `best ${formatDuration(t.value)}`
  if (t.kind === 'load') return `e1RM ${formatWeight(s.e1rm, unit)} · ${formatWeight(s.volume, unit)} vol`
  return `${s.sets.filter((x) => !x.isWarmup).reduce((n, x) => n + (x.reps ?? 0), 0)} reps`
}

/** Bottom sheet showing an exercise's recent-session history: a trend
 *  sparkline (e1RM, best reps or best hold) plus a per-session breakdown (date · e1RM · volume · sets). */
export function ExerciseHistorySheet({ exerciseId, exerciseName, onClose }: ExerciseHistorySheetProps) {
  const { user } = useAuth()
  const { data: sessions = [], isLoading } = useExerciseHistory(exerciseId, user?.id)
  const unit = usePrefs((s) => s.weightUnit)
  // Oldest→newest, and only sessions measured the way the latest one is: a weighted day and a
  // bodyweight day are not on one scale.
  const trends = sessions.map(trendValue)
  const trend = trends.filter((t) => t.kind === trends[0]?.kind && t.value > 0).map((t) => t.value).reverse()

  return (
    <div className="fixed inset-0 z-40 flex items-end bg-black/40" onClick={onClose}>
      <div
        className="mx-auto max-h-[85vh] w-full max-w-md space-y-3 overflow-y-auto rounded-t-2xl bg-surface p-4"
        style={{ paddingBottom: 'calc(env(safe-area-inset-bottom) + 1rem)' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-semibold text-text">{exerciseName}</h2>
          {trend.length > 1 ? <Sparkline values={trend} /> : null}
        </div>
        {isLoading ? (
          <p className="text-muted">Loading…</p>
        ) : sessions.length === 0 ? (
          <p className="text-muted">No history yet for this exercise.</p>
        ) : (
          <ul className="space-y-2">
            {sessions.slice(0, 10).map((s) => (
              <li key={s.sessionId} className="rounded-xl border border-border bg-bg p-3">
                <div className="flex justify-between text-sm">
                  <span className="font-medium text-text">{formatDay(s.date)}</span>
                  <span className="text-muted">
                    {meta(s, unit)}
                  </span>
                </div>
                <div className="mt-1 text-sm text-muted">
                  {s.sets
                    .filter((x) => x.reps != null || x.durationSeconds != null)
                    .map((x) => setLine(x, unit))
                    .join(', ')}
                </div>
              </li>
            ))}
          </ul>
        )}
        <button type="button" onClick={onClose} className="w-full rounded-xl border border-border bg-bg py-3 text-text">
          Close
        </button>
      </div>
    </div>
  )
}
