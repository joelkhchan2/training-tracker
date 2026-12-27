import { Card } from '../../components/ui/Card'
import { useTraining } from '../../data/training'
import { formatDay, parseVGrade } from '../../domain'
import { useAuth } from '../../lib/useAuth'
import { usePrefs } from '../settings/usePrefs'
import { insightText } from './insightText'

/** On a climbing day: the last session and where the hardest grades stand. */
export function ClimbingBrief() {
  const { user } = useAuth()
  const { training } = useTraining(user?.id)
  const unit = usePrefs(s => s.weightUnit)
  const climbs = training?.climbs.filter(c => c.date <= training.today) ?? []
  const date = climbs.at(-1)?.date
  if (!training || !date) return null
  const by = new Map<number, number>()
  for (const c of climbs) { const g = parseVGrade(c.grade); if (c.date === date && g != null && c.count > 0) by.set(g, (by.get(g) ?? 0) + c.count) }
  const sent = [...by].sort((a, b) => b[0] - a[0]).map(([g, n]) => `V${g}×${n}`).join(', ')
  return (
    <Card className="space-y-1 text-sm text-muted">
      <p><span className="font-semibold text-text">Last time</span> {formatDay(date, training.today)}: {sent || 'no sends'}</p>
      {training.insights.filter(i => i.area === 'climbing').map(i => {
        const [subject, text] = insightText(i, training.today, unit)
        return <p key={i.kind}><span className="font-semibold text-text">{subject}</span> {text}</p>
      })}
    </Card>
  )
}
