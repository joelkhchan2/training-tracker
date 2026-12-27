import { formatDay, type Insight, type WeightUnit } from '../../domain'
import { changeText, exercisePath, valueText } from './progressFormat'

const n1 = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1))
const list = (xs: string[], more: number) => (more > 0 ? `${xs.join(', ')} and ${more} more` : xs.join(', '))

/** Words for one computed fact: what it is about, then what the log says. */
export function insightText(i: Insight, today: string, unit: WeightUnit): [subject: string, text: string] {
  switch (i.kind) {
    case 'idle': return ['Time off', `last session ${i.days} days ago`]
    case 'topGrade': return [`V${i.grade}`, `${i.sends} send${i.sends === 1 ? '' : 's'} in 90 days, ${i.tone === 'level' ? 'the same as' : i.tone === 'up' ? 'up from' : 'down from'} ${i.previous} before`]
    case 'project': return [`V${i.grade}`, `${i.attempts} tr${i.attempts === 1 ? 'y' : 'ies'} in 90 days, not sent yet`]
    case 'bests': return [`${i.count} new best${i.count === 1 ? '' : 's'}`, `in 4 weeks: ${list(i.names, i.count - i.names.length)}`]
    case 'lift': {
      const change = changeText(i.measure, i.from, i.to, unit)
      const to = valueText(i.measure, i.to, unit)
      return [i.name, change === 'Level' || i.tone === 'level' ? `holding at ${to}` : `${change.toLowerCase()} to ${to}`]
    }
    case 'untrained': return [i.name, `not trained since ${formatDay(i.lastDate, today)}`]
    case 'volume': return [i.group, i.to === 0 ? `no sets in 4 weeks, was ${n1(i.from)} a week` : `${n1(i.to)} sets a week, ${i.to > i.from ? 'up' : 'down'} from ${n1(i.from)}`]
    case 'weighIn': return ['Body weight', `last logged ${formatDay(i.date, today)}; strength levels depend on it`]
  }
}

/** Where tapping it goes, if anywhere more specific than the tab. */
export function insightPath(i: Insight): string {
  if (i.kind === 'lift' || i.kind === 'untrained') return exercisePath(i.key)
  if (i.kind === 'bests') return '/history'
  return `/progress?tab=${i.area === 'climbing' ? 'climbing' : 'strength'}`
}
