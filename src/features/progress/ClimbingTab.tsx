import { useMemo, useState } from 'react'
import { Card } from '../../components/ui/Card'
import type { Training } from '../../data/training'
import { climbingProgress, formatDay, hardSendsByMonth } from '../../domain'
import { cn } from '../../lib/cn'
import { ClimbingProgressCard } from './ClimbingProgressCard'
import { ExerciseRow } from './ExerciseRow'

/** Lifts that carry over most to climbing. */
const FOR_CLIMBING = /pull ?-?ups?\b|chin ?-?ups?\b|front lever|\bhangs?\b|hangboard|muscle ?-?up/i

const monthName = (m: string, long = false) => new Date(`${m}-15T12:00:00`).toLocaleDateString(undefined, { month: long ? 'long' : 'short' })

export function ClimbingTab({ training }: { training: Training }) {
  const { climbs, grades, today, exercises } = training
  const hard = useMemo(() => hardSendsByMonth(climbs, today), [climbs, today])
  const recent = useMemo(() => climbingProgress(climbs, today).grades, [climbs, today])
  const support = exercises.filter(e => FOR_CLIMBING.test(e.name))
  const top = grades[0]
  if (!top) return <Card><p className="text-muted">Log a climbing session to follow your grades here.</p></Card>
  const projects = recent.filter(g => g.grade > top.grade && g.attempts > 0)
  const atTop = recent.find(g => g.grade === top.grade)
  return (
    <div className="space-y-6">
      <Card className="flex items-center gap-4">
        <span className="text-5xl font-black text-accent">V{top.grade}</span>
        <div className="min-w-0 text-sm text-muted">
          <p className="text-base font-semibold text-text">Hardest send</p>
          <p>First on {formatDay(top.firstSent, today)}, {top.sends} logged send{top.sends === 1 ? '' : 's'}</p>
          <p>{projects.length > 0 ? projects.map(p => `V${p.grade}: ${p.attempts} tries, not sent yet`).join(' · ')
            : atTop?.rate != null ? `Sending ${Math.round(atTop.rate * 100)}% of V${top.grade} tries. No V${top.grade + 1} tries logged yet.` : `No V${top.grade + 1} tries logged yet.`}</p>
        </div>
      </Card>

      {hard ? <HardSends hard={hard} /> : null}
      <ClimbingProgressCard climbs={climbs} today={today} />

      <section className="space-y-3">
        <h2 className="text-lg font-semibold text-text">Grade by grade</h2>
        <Card>
          <ul className="divide-y divide-border">
            {grades.map(g => (
              <li key={g.grade} className="flex items-baseline justify-between gap-3 py-2 text-sm text-muted">
                <span className="w-9 text-base font-bold text-text">V{g.grade}</span>
                <span className="flex-1">first {formatDay(g.firstSent, today)}</span>
                <span><span className="font-semibold text-text">{g.sends}</span> send{g.sends === 1 ? '' : 's'}</span>
              </li>
            ))}
          </ul>
          <p className="pt-2 text-xs text-muted">All sends, repeats included. First dates start with your first logged session.</p>
        </Card>
      </section>

      {support.length > 0 ? (
        <section className="space-y-3">
          <h2 className="text-lg font-semibold text-text">Strength for climbing</h2>
          {support.map(e => <ExerciseRow key={e.key} e={e} today={today} />)}
        </section>
      ) : null}
    </div>
  )
}

/** Sends per month at the hardest grade and the one below: tap a month to read it. */
function HardSends({ hard }: { hard: NonNullable<ReturnType<typeof hardSendsByMonth>> }) {
  const { grade, months } = hard
  const [picked, setPicked] = useState(months.length - 1)
  const sel = months[Math.min(picked, months.length - 1)]
  const max = Math.max(1, ...months.map(m => m.top + m.second))
  const below = grade > 0
  return (
    <section className="space-y-3">
      <h2 className="text-lg font-semibold text-text">Hard sends by month</h2>
      <Card className="space-y-2">
        <p className="text-sm" aria-live="polite">
          <span className="font-semibold text-text">{monthName(sel.month, true)}: {sel.top} V{grade}{below ? `, ${sel.second} V${grade - 1}` : ''}</span>
          <span className="text-muted"> in {sel.sessions} climbing day{sel.sessions === 1 ? '' : 's'}</span>
        </p>
        <div className="flex items-end gap-1.5">
          {months.map((m, i) => (
            <button key={m.month} type="button" aria-pressed={m === sel} onClick={() => setPicked(i)}
              aria-label={`${monthName(m.month, true)}: ${m.top} V${grade}${below ? `, ${m.second} V${grade - 1}` : ''}`} className="flex min-w-0 flex-1 flex-col items-center gap-1">
              <span className="flex h-28 w-full max-w-8 flex-col justify-end gap-0.5">
                {m.top > 0 ? <span className="block rounded-t bg-accent" style={{ height: `${(m.top / max) * 100}%` }} /> : null}
                {below && m.second > 0 ? <span className={cn('block bg-muted opacity-50', m.top === 0 && 'rounded-t')} style={{ height: `${(m.second / max) * 100}%` }} /> : null}
              </span>
              <span className={cn('text-xs', m === sel ? 'font-semibold text-text' : 'text-muted')}>{monthName(m.month)}</span>
            </button>
          ))}
        </div>
        <p className="flex gap-4 text-xs text-muted">
          <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-accent" />V{grade}</span>
          {below ? <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-muted opacity-50" />V{grade - 1}</span> : null}
          <span>Repeats included</span>
        </p>
      </Card>
    </section>
  )
}
