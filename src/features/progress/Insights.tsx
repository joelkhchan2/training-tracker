import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Card } from '../../components/ui/Card'
import type { Training } from '../../data/training'
import type { Insight, Tone } from '../../domain'
import { cn } from '../../lib/cn'
import { usePrefs } from '../settings/usePrefs'
import { insightPath, insightText } from './insightText'

const MARK: Record<Tone, [string, string]> = { up: ['▲', 'Up'], down: ['▼', 'Down'], level: ['■', 'Holding'], note: ['●', 'Note'] }
const SHOWN = 6

function Row({ i, today }: { i: Insight; today: string }) {
  const nav = useNavigate()
  const unit = usePrefs(s => s.weightUnit)
  const [subject, text] = insightText(i, today, unit)
  const [mark, label] = MARK[i.tone]
  return (
    <li>
      <button type="button" onClick={() => nav(insightPath(i))} className="flex min-h-11 w-full items-center gap-3 py-1.5 text-left text-sm text-muted">
        <span role="img" aria-label={label} className={cn('w-4 shrink-0 text-center text-xs', i.tone === 'up' ? 'text-accent' : 'text-muted')}>{mark}</span>
        <span className="min-w-0"><span className="font-semibold text-text">{subject}</span> {text}</span>
      </button>
    </li>
  )
}

/** What the log says right now: recalculated after every session, never written by hand. */
export function Insights({ training }: { training: Training }) {
  const [all, setAll] = useState(false)
  const { insights, today } = training
  if (insights.length === 0) return null
  return (
    <section className="space-y-3">
      <h2 className="text-lg font-semibold text-text">Where you stand</h2>
      <Card>
        <ul className="divide-y divide-border">{(all ? insights : insights.slice(0, SHOWN)).map((i, k) => <Row key={k} i={i} today={today} />)}</ul>
        {insights.length > SHOWN ? <button type="button" className="min-h-11 text-sm font-semibold text-accent" onClick={() => setAll(!all)}>{all ? 'Show fewer' : `Show all ${insights.length}`}</button> : null}
        <p className="pt-1 text-xs text-muted">Lifts: last 8 weeks against the 8 before. Sets: last 4 weeks against the 4 before.</p>
      </Card>
    </section>
  )
}
