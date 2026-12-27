import type { SessionRecord } from '../../domain'
import { cn } from '../../lib/cn'
import { Sprite } from '../game/Sprite'
import { usePrefs } from '../settings/usePrefs'
import { setText, valueText } from './progressFormat'

export function BestBadge({ children, className }: { children: string; className?: string }) {
  return <span className={cn('inline-block shrink-0 rounded bg-accent px-1.5 py-0.5 text-xs font-semibold text-accent-fg', className)}>{children}</span>
}

/** 'Pull-ups: 15 reps (was 14 reps)'. Weights add the estimate, the number that was beaten. */
export function BestLine({ record: r, named = true }: { record: SessionRecord; named?: boolean }) {
  const unit = usePrefs(s => s.weightUnit)
  const set = setText(r.point, r.measure, unit)
  const value = valueText(r.measure, r.point.value, unit), was = valueText(r.measure, r.previous, unit)
  const plain = r.measure === 'reps' || r.measure === 'hold'
  return (
    <span>
      {named ? <span className="font-semibold">{r.name}: </span> : null}{set}
      {plain ? ` (was ${was})` : r.estimates1rm ? ` (est. max ${value}, was ${was})` : ''}
    </span>
  )
}

/** The records a session just set. Nothing to show renders nothing. */
export function NewBests({ records }: { records: SessionRecord[] }) {
  if (records.length === 0) return null
  return (
    <section aria-label="New bests" className="space-y-2 rounded-2xl border border-accent bg-surface p-3">
      <p className="flex items-center gap-2 font-semibold text-text"><Sprite id="icons/q-pr" size={24} />{records.length === 1 ? 'New best' : `${records.length} new bests`}</p>
      <ul className="space-y-1 text-sm text-text">{records.map(r => <li key={r.key}><BestLine record={r} /></li>)}</ul>
    </section>
  )
}
