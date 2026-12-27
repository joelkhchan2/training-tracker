import { useMemo, useState } from 'react'
import { Card } from '../../components/ui/Card'
import type { Training } from '../../data/training'
import type { CardioRecord } from '../../data/cardioRecords'
import { formatDay, formatPace, MUSCLE_GROUPS } from '../../domain'
import { ExerciseRow } from './ExerciseRow'

type Sort = 'trained' | 'newest' | 'name'
const FIELD = 'min-h-[44px] rounded-xl border border-border bg-transparent px-3 py-2 text-sm text-text'

function CardioRecordCard({ r }: { r: CardioRecord }) {
  const pace = r.bestPaceDurationMinutes != null && r.bestPaceDistanceKm != null ? formatPace(r.bestPaceDurationMinutes, r.bestPaceDistanceKm) : null
  const detail = [r.bestDistanceKm > 0 ? `${r.bestDistanceKm} km` : null, pace ? `${pace} /km` : null, r.bestDurationMinutes > 0 ? `${r.bestDurationMinutes} min` : null].filter(Boolean).join('  ·  ')
  return (
    <Card>
      <p className="font-medium text-text">{r.activity}</p>
      {detail ? <p className="text-sm text-muted">{detail}</p> : null}
    </Card>
  )
}

export function RecordsTab({ training }: { training: Training }) {
  const [query, setQuery] = useState('')
  const [group, setGroup] = useState('All')
  const [sort, setSort] = useState<Sort>('trained')
  const { exercises, grades, cardio, today } = training
  const groups = useMemo(() => ['All', ...MUSCLE_GROUPS.filter(g => exercises.some(e => e.group === g)), ...(exercises.some(e => e.group === 'Unknown') ? ['Other'] : [])], [exercises])
  const visible = useMemo(() => {
    const q = query.trim().toLowerCase()
    const out = exercises.filter(e => (group === 'All' || (group === 'Other' ? e.group === 'Unknown' : e.group === group)) && e.name.toLowerCase().includes(q))
    if (sort === 'name') out.sort((a, b) => a.name.localeCompare(b.name))
    if (sort === 'newest') out.sort((a, b) => (a.best.date < b.best.date ? 1 : a.best.date > b.best.date ? -1 : 0))
    return out // most trained first already
  }, [exercises, query, group, sort])
  if (exercises.length === 0 && grades.length === 0 && cardio.length === 0) return <Card><p className="text-muted">Log some workouts to see your records here.</p></Card>
  const plain = query === '' && group === 'All'
  const top = grades[0]
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        <input type="search" aria-label="Search records" value={query} onChange={e => setQuery(e.target.value)} placeholder="Search records" className={`${FIELD} w-full`} />
        <select aria-label="Filter by muscle" value={group} onChange={e => setGroup(e.target.value)} className={`${FIELD} flex-1`}>
          {groups.map(g => <option key={g} value={g}>{g === 'All' ? 'All muscles' : g}</option>)}
        </select>
        <select aria-label="Sort records" value={sort} onChange={e => setSort(e.target.value as Sort)} className={`${FIELD} flex-1`}>
          <option value="trained">Most trained</option>
          <option value="newest">Newest record</option>
          <option value="name">Name A–Z</option>
        </select>
      </div>
      {plain && top ? (
        <Card className="flex items-baseline justify-between gap-3">
          <p className="font-medium text-text">Climbing, hardest send</p>
          <p className="text-sm text-muted"><span className="text-base font-semibold text-text">V{top.grade}</span> · {formatDay(top.firstSent, today)}</p>
        </Card>
      ) : null}
      {visible.length === 0 && !plain ? <Card><p className="text-muted">No matching records.</p></Card> : visible.map(e => <ExerciseRow key={e.key} e={e} today={today} />)}
      {plain && cardio.length > 0 ? (
        <>
          <p className="text-sm font-medium text-muted">Cardio</p>
          {cardio.map(c => <CardioRecordCard key={c.activity} r={c} />)}
        </>
      ) : null}
    </div>
  )
}
