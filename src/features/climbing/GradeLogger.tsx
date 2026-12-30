import { Card } from '../../components/ui/Card'
import { NumberField } from '../../components/ui/NumberField'
import { formatVGrade } from '../../domain'
import { cn } from '../../lib/cn'
import { useClimbingDraft } from './climbingDraftStore'
import { GRADES } from './grades'

/** Climbing entry: every grade is a card with its attempts and sends. New problems and repeats
 *  (already sent on an earlier day) sit side by side. Repeats are still training load, but only new
 *  problems measure progress, so they are counted apart. */
export function GradeLogger() {
  const entries = useClimbingDraft((s) => s.entries)
  const patch = useClimbingDraft((s) => s.patch)

  return (
    <Card className="space-y-3">
      <p className="text-sm text-muted">Attempts &amp; sends per grade</p>
      <div className="space-y-3">
        {GRADES.map((g) => {
          const e = entries[g]
          const counts = {
            attempts: e?.attempts ?? 0,
            sends: e?.sends ?? 0,
            repeatAttempts: e?.repeatAttempts ?? 0,
            repeatSends: e?.repeatSends ?? 0,
          }
          const active = Object.values(counts).some((v) => v > 0)
          const grade = formatVGrade(g)
          const columns = [
            { heading: 'New', attempts: 'attempts', sends: 'sends', prefix: grade },
            { heading: 'Repeat', attempts: 'repeatAttempts', sends: 'repeatSends', prefix: `${grade} repeat` },
          ] as const
          return (
            <div key={g} className={cn('space-y-2 rounded-2xl border p-3', active ? 'border-accent bg-accent/10' : 'border-border bg-bg')}>
              <div className="flex items-center justify-between">
                <span className="text-xl font-extrabold text-text">{grade}</span>
                {active ? <span aria-hidden className="h-2.5 w-2.5 rounded-full bg-accent" /> : null}
              </div>
              <div className="grid grid-cols-2 gap-3">
                {columns.map((col) => (
                  <div key={col.heading} className="min-w-0 space-y-2">
                    <span className="block text-xs font-semibold text-text">{col.heading}</span>
                    {(['attempts', 'sends'] as const).map((k) => (
                      <div key={k}>
                        <span className="block text-[10px] font-medium uppercase tracking-wide text-muted">{k}</span>
                        <NumberField label={`${col.prefix} ${k}`} labelClassName="sr-only" value={counts[col[k]]} onChange={(v) => patch(g, col[k], v)} min={0} integer compact />
                      </div>
                    ))}
                  </div>
                ))}
              </div>
            </div>
          )
        })}
      </div>
    </Card>
  )
}
