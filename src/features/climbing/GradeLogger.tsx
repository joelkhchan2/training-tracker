import { useState } from 'react'
import { Button } from '../../components/ui/Button'
import { Card } from '../../components/ui/Card'
import { NumberField } from '../../components/ui/NumberField'
import { formatVGrade } from '../../domain'
import { cn } from '../../lib/cn'
import { useClimbingDraft } from './climbingDraftStore'
import { GRADES, gradesToShow } from './grades'

type Tap = { grade: number; kind: 'sent' | 'tried'; repeat: boolean }

/** Climbing entry built for chalky hands: one tap per try, on big buttons, with Undo. New problems and
 *  repeats (already sent on an earlier day) are counted apart, because only new ones measure progress.
 *  "Edit numbers" swaps to exact fields. */
export function GradeLogger() {
  const entries = useClimbingDraft((s) => s.entries)
  const lastTop = useClimbingDraft((s) => s.lastTopGrade)
  const patch = useClimbingDraft((s) => s.patch)
  const tap = useClimbingDraft((s) => s.tap)
  const [repeat, setRepeat] = useState(false)
  const [editing, setEditing] = useState(false)
  const [showAll, setShowAll] = useState(false)
  const [taps, setTaps] = useState<Tap[]>([])

  const entered = GRADES.filter((g) => { const e = entries[g]; return !!e && !!(e.attempts || e.sends || e.repeatAttempts || e.repeatSends) })
  const grades = showAll ? GRADES : gradesToShow(lastTop, entered)
  const last = taps[taps.length - 1]

  function doTap(grade: number, kind: Tap['kind']) {
    tap(grade, kind, repeat)
    setTaps((t) => [...t, { grade, kind, repeat }])
  }
  function undo() {
    if (!last) return
    tap(last.grade, last.kind, last.repeat, -1)
    setTaps((t) => t.slice(0, -1))
  }

  return (
    <Card className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm text-muted">{editing ? 'Exact numbers per grade' : 'Tap once per try'}</p>
        <button type="button" className="min-h-11 px-1 text-sm text-accent underline" onClick={() => { setEditing(!editing); setTaps([]) }}>
          {editing ? 'Back to tapping' : 'Edit numbers'}
        </button>
      </div>

      {!editing ? (
        <div className="grid grid-cols-2 gap-1 rounded-xl border border-border bg-bg p-1" role="group" aria-label="Problem type">
          {[false, true].map((r) => (
            <button key={String(r)} type="button" aria-pressed={repeat === r} onClick={() => setRepeat(r)}
              className={cn('min-h-11 min-w-0 rounded-lg px-1 text-sm', repeat === r ? 'bg-accent font-semibold text-accent-fg' : 'text-muted')}>
              {r ? 'Repeats' : 'New problems'}
            </button>
          ))}
        </div>
      ) : null}

      <ul className="space-y-2">
        {grades.map((g) => {
          const e = entries[g]
          const n = { attempts: e?.attempts ?? 0, sends: e?.sends ?? 0, repeatAttempts: e?.repeatAttempts ?? 0, repeatSends: e?.repeatSends ?? 0 }
          const active = entered.includes(g)
          const grade = formatVGrade(g)
          const summary = [
            n.attempts || n.sends ? `${n.sends} of ${Math.max(n.attempts, n.sends)} sent` : null,
            n.repeatAttempts || n.repeatSends ? `repeats ${n.repeatSends} of ${Math.max(n.repeatAttempts, n.repeatSends)}` : null,
          ].filter(Boolean).join(' · ')
          return (
            <li key={g} className={cn('rounded-2xl border p-2', active ? 'border-accent bg-accent/10' : 'border-border bg-bg')}>
              <div className="flex items-center gap-2">
                <div className="min-w-0 flex-1 pl-1">
                  <p className="text-xl font-extrabold leading-tight text-text">{grade}</p>
                  <p className="text-xs text-muted" aria-live="polite">{summary || (editing ? '' : 'none yet')}</p>
                </div>
                {!editing ? (
                  <>
                    <Button size="sm" variant="secondary" className="min-h-12 w-[72px] shrink-0 px-1" aria-label={`${grade}${repeat ? ' repeat' : ''} tried`} onClick={() => doTap(g, 'tried')}>Tried</Button>
                    <Button size="sm" className="min-h-12 w-[72px] shrink-0 px-1" aria-label={`${grade}${repeat ? ' repeat' : ''} sent`} onClick={() => doTap(g, 'sent')}>Sent</Button>
                  </>
                ) : null}
              </div>
              {editing ? (
                <div className="mt-2 grid grid-cols-2 gap-3">
                  {([
                    { heading: 'New', attempts: 'attempts', sends: 'sends', prefix: grade },
                    { heading: 'Repeat', attempts: 'repeatAttempts', sends: 'repeatSends', prefix: `${grade} repeat` },
                  ] as const).map((col) => (
                    <div key={col.heading} className="min-w-0 space-y-2">
                      <span className="block text-xs font-semibold text-text">{col.heading}</span>
                      {(['attempts', 'sends'] as const).map((k) => (
                        <div key={k}>
                          <span className="block text-xs text-muted">{k === 'attempts' ? 'Attempts' : 'Sends'}</span>
                          <NumberField label={`${col.prefix} ${k}`} labelClassName="sr-only" value={n[col[k]]} onChange={(v) => patch(g, col[k], v)} min={0} integer compact />
                        </div>
                      ))}
                    </div>
                  ))}
                </div>
              ) : null}
            </li>
          )
        })}
      </ul>
      <div className="flex gap-2">
        {grades.length < GRADES.length || showAll ? (
          <Button size="sm" variant="ghost" className="flex-1" onClick={() => setShowAll(!showAll)}>{showAll ? 'Fewer grades' : 'All grades'}</Button>
        ) : null}
        {last ? (
          <Button size="sm" variant="secondary" className="flex-1" onClick={undo}>Undo {formatVGrade(last.grade)} {last.kind}</Button>
        ) : null}
      </div>
    </Card>
  )
}
