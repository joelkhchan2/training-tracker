import { useMemo } from 'react'
import { Card } from '../../components/ui/Card'
import { useGame } from '../../data/game'
import { climbingProgress } from '../../domain'
import { useToday } from '../../lib/useToday'

const SHOWN = 5

/** Climbing at a glance: new problems sent per grade in the last 90 days against the 90 before, with
 *  the send rate. Hidden until there is climbing to show. */
export function ClimbingProgressCard({ userId }: { userId: string | undefined }) {
  const { data } = useGame(userId)
  const today = useToday()
  const { grades, mixed } = useMemo(() => {
    if (!data) return { grades: [], mixed: false }
    const dates = new Map(data.sessions.map(s => [s.id, s.date]))
    return climbingProgress(data.climbs.flatMap(c => {
      const date = dates.get(c.sessionId)
      return date ? [{ date, grade: c.grade, count: c.count, attempts: c.attempts, repeatCount: c.repeatCount, repeatAttempts: c.repeatAttempts }] : []
    }), today)
  }, [data, today])
  if (grades.length === 0) return null
  const shown = grades.slice(0, SHOWN)
  const max = Math.max(1, ...shown.map(g => Math.max(g.sends, g.previousSends)))
  return (
    <section className="space-y-3">
      <h2 className="text-lg font-semibold text-text">Climbing, last 90 days</h2>
      <Card className="space-y-3">
        <ul className="space-y-3">
          {shown.map(g => (
            <li key={g.grade} className="flex items-center gap-3">
              <span className="w-9 shrink-0 text-lg font-extrabold text-text">V{g.grade}</span>
              <div className="min-w-0 flex-1 space-y-1" aria-hidden="true">
                <div className="h-3 rounded-r bg-accent" style={{ width: `${(g.sends / max) * 100}%`, minWidth: g.sends > 0 ? 4 : 0 }} />
                <div className="h-1.5 rounded-r bg-muted opacity-60" style={{ width: `${(g.previousSends / max) * 100}%` }} />
              </div>
              <span className="w-28 shrink-0 text-right text-xs text-muted">
                <span className="block text-sm font-semibold text-text">{g.sends} sent</span>
                {g.rate != null ? `${Math.round(g.rate * 100)}% of ${g.attempts} tries` : 'not tried'}
              </span>
            </li>
          ))}
        </ul>
        <p className="text-xs text-muted">
          Thin bar: the 90 days before. New problems only{mixed ? ', except sessions logged before repeats were counted apart' : ''}.
        </p>
      </Card>
    </section>
  )
}
