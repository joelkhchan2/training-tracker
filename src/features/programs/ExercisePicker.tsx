import { useMemo, useState, type FormEvent, type ReactNode } from 'react'
import { Button } from '../../components/ui/Button'
import { Select } from '../../components/ui/Select'
import { TextField } from '../../components/ui/TextField'
import { useExerciseCatalog } from '../../data/exerciseCatalog'
import { isFavorite, useFavoriteIds, useToggleFavorite } from '../../data/favoriteExercises'
import {
  alternatesFor, describeExercise, EQUIPMENT, findExercise, formatDay, mostUsed, MUSCLE_GROUPS, sameExercise, searchExercises, standing,
  type CatalogItem, type Equipment,
} from '../../domain'
import { cn } from '../../lib/cn'
import { useAuth } from '../../lib/useAuth'
import { useToday } from '../../lib/useToday'
import type { DraftExerciseKind } from '../../domain/programDraft'
import { kindForExerciseType } from './exerciseKind'

export interface PickedExercise {
  exerciseName: string
  kind: DraftExerciseKind
  exerciseId?: string
  /** How its sets are entered, for sessionStore's `defaultInputType`. Null for a typed custom name. */
  exerciseType?: string | null
}

export interface ExercisePickerProps {
  onPick: (exercise: PickedExercise) => void
  /** The exercise being replaced: stand-ins for it are listed first. */
  similarTo?: { id: string | null; name: string }
  /** Keep the search box and filters in view while the list scrolls (inside a sheet). */
  pinned?: boolean
}

type CustomKind = DraftExerciseKind | 'timed'
const KIND_OPTIONS: { value: CustomKind; label: string }[] = [
  { value: 'strength', label: 'Weight and reps' },
  { value: 'bodyweight', label: 'Body weight, reps' },
  { value: 'timed', label: 'Time (holds, hangs)' },
]
const PAGE = 30

function Chips<T extends string>({ label, all, options, value, onChange }: { label: string; all: string; options: readonly T[]; value: T | null; onChange: (v: T | null) => void }) {
  return (
    <div role="group" aria-label={label} className="-mx-4 flex gap-2 overflow-x-auto px-4 [scrollbar-width:none]">
      {[null, ...options].map(o => (
        <button key={o ?? 'all'} type="button" aria-pressed={value === o} onClick={() => onChange(value === o ? null : o)}
          className={cn('min-h-10 shrink-0 rounded-full border px-3 text-sm', value === o ? 'border-accent bg-accent/20 font-semibold text-text' : 'border-border text-muted')}>
          {o ?? all}
        </button>
      ))}
    </div>
  )
}

/** The exercise list used wherever an exercise is chosen: program builder, workout and climbing screens,
 *  replacing an exercise, the home list and merging. With nothing typed it leads with what the user trains
 *  most; typing or a filter searches the whole catalog. It never creates an exercise itself: a typed name
 *  goes to `onPick` and becomes a catalog row when the workout or program is saved. */
export function ExercisePicker({ onPick, similarTo, pinned }: ExercisePickerProps) {
  const { user } = useAuth()
  const today = useToday()
  const { items, index, isLoading, isError, refetch } = useExerciseCatalog(user?.id)
  const favoriteIds = useFavoriteIds(user?.id)
  const { mutate: toggleFavorite } = useToggleFavorite()

  const [term, setTerm] = useState('')
  const [group, setGroup] = useState<string | null>(null)
  const [equipment, setEquipment] = useState<Equipment | null>(null)
  const [shown, setShown] = useState(PAGE)
  const [custom, setCustom] = useState<{ name: string; kind: CustomKind } | null>(null)

  const typed = term.trim()
  const filtered = group !== null || equipment !== null
  const searching = typed !== '' || filtered
  const found = useMemo(() => (searching ? searchExercises(index, typed, { group, equipment }) : null), [index, searching, typed, group, equipment])
  const { id: similarId, name: similarName } = similarTo ?? { id: null, name: '' }
  const sections = useMemo(() => {
    const seen = new Set<string>()
    const take = (list: CatalogItem[], n: number) => list.filter(i => !seen.has(i.id)).slice(0, n).map(i => { seen.add(i.id); return i })
    const replacing = similarName ? findExercise(items, similarId, similarName) : null
    if (replacing) seen.add(replacing.id)
    const logged = items.filter(i => i.usage)
    return [
      { title: `Instead of ${similarName}`, list: take(alternatesFor(replacing, items), 6) },
      { title: 'Your most used', list: take(mostUsed(items, 20), 10) },
      { title: 'Favorites', list: take(favoriteIds.flatMap(id => items.find(i => i.ids.includes(id)) ?? []), 50) },
      { title: 'Recent', list: take([...logged].sort((a, b) => ((a.usage?.lastDate ?? '') < (b.usage?.lastDate ?? '') ? 1 : -1)), 5) },
      { title: 'Well known', list: take(items.filter(i => !i.usage).sort((a, b) => standing(b) - standing(a)), 10) },
    ].filter(s => s.list.length > 0)
  }, [items, favoriteIds, similarId, similarName])

  const existing = custom ? sameExercise(index, custom.name) : null
  const near = custom && !existing && custom.name.trim().length > 2 ? searchExercises(index, custom.name) : null
  const lookalikes = near && !near.near ? near.items.slice(0, 3) : []

  function pickItem(item: CatalogItem) {
    onPick({ exerciseName: item.name, kind: kindForExerciseType(item.exerciseType), exerciseId: item.id, exerciseType: item.exerciseType })
  }
  function addCustom() {
    const name = custom?.name.trim().replace(/\s+/g, ' ')
    if (!custom || !name) return
    if (existing) pickItem(existing)
    else onPick({ exerciseName: name, kind: custom.kind === 'strength' ? 'strength' : 'bodyweight', exerciseType: custom.kind === 'timed' ? 'timed' : null })
    setCustom(null)
  }
  const restart = () => setShown(PAGE)

  const rows = (list: CatalogItem[]) => (
    <ul className="space-y-2">
      {list.map(item => {
        const starred = isFavorite(item, favoriteIds)
        const detail = [describeExercise(item), item.usage ? `${item.usage.sessions} ${item.usage.sessions === 1 ? 'session' : 'sessions'}, last ${formatDay(item.usage.lastDate, today)}` : null].filter(Boolean).join(' · ')
        return (
          <li key={item.id} className="flex items-stretch rounded-xl border border-border bg-surface">
            <button type="button" onClick={() => pickItem(item)} className="min-h-12 min-w-0 flex-1 py-2.5 pl-4 text-left text-text">
              <span className="block">{item.name}</span>
              {detail ? <span className="block text-xs text-muted">{detail}</span> : null}
            </button>
            <button type="button" aria-label={starred ? `Unfavorite ${item.name}` : `Favorite ${item.name}`} onClick={() => toggleFavorite({ item, isFavorited: starred })}
              className="w-12 shrink-0 text-lg leading-none text-muted hover:text-text">
              {starred ? '★' : '☆'}
            </button>
          </li>
        )
      })}
    </ul>
  )

  let list: ReactNode
  if (isLoading) list = <p role="status" className="text-sm text-muted">Loading exercises…</p>
  else if (isError) {
    list = (
      <div role="alert" className="space-y-2 text-sm text-muted">
        <p>The exercise list could not be loaded. You can still add one by name below.</p>
        <Button type="button" variant="secondary" size="sm" onClick={refetch}>Try again</Button>
      </div>
    )
  } else if (found) {
    list = (
      <div className="space-y-3">
        {found.near ? (
          <p role="status" className="text-sm text-muted">
            No match for “{typed}”{filtered ? ` in ${[group, equipment].filter(Boolean).join(', ')}` : ''}.{found.items.length > 0 ? ' Closest:' : ''}
          </p>
        ) : found.items.length === 0 ? <p role="status" className="text-sm text-muted">No exercises fit these filters.</p> : null}
        {rows(found.items.slice(0, shown))}
        {found.items.length > shown ? <Button type="button" variant="secondary" size="sm" fullWidth onClick={() => setShown(shown + PAGE)}>Show more ({found.items.length - shown})</Button> : null}
        {filtered && (found.near || found.items.length < 3) ? <Button type="button" variant="secondary" size="sm" fullWidth onClick={() => { setGroup(null); setEquipment(null); restart() }}>Clear filters</Button> : null}
      </div>
    )
  } else {
    list = sections.map(s => (
      <section key={s.title} className="space-y-2">
        <h3 className="text-sm font-medium text-muted">{s.title}</h3>
        {rows(s.list)}
      </section>
    ))
  }

  return (
    <div className="space-y-5">
      <form role="search" onSubmit={(e: FormEvent) => { e.preventDefault(); (document.activeElement as HTMLElement | null)?.blur() }}
        className={cn('space-y-3', pinned && 'sticky -top-4 z-10 -mx-4 border-b border-border bg-surface px-4 pb-3 pt-4')}>
        <input type="search" aria-label="Search exercises" value={term} onChange={e => { setTerm(e.target.value); restart() }} placeholder="Name, muscle or equipment" autoComplete="off" enterKeyHint="search"
          className="h-12 w-full rounded-xl border border-border bg-bg px-4 text-base text-text placeholder:text-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent" />
        <Chips label="Muscle" all="All muscles" options={MUSCLE_GROUPS} value={group} onChange={v => { setGroup(v); restart() }} />
        <Chips label="Equipment" all="Any equipment" options={EQUIPMENT} value={equipment} onChange={v => { setEquipment(v); restart() }} />
      </form>

      {list}

      <div className="border-t border-border pt-4">
        {custom ? (
          <div className="space-y-3">
            <h3 className="text-sm font-medium text-muted">Add custom exercise</h3>
            <TextField label="Custom exercise name" value={custom.name} onChange={name => setCustom({ ...custom, name })} placeholder="e.g. Zercher Squat" />
            {existing ? <p role="status" className="text-sm text-text">Already in the list as <span className="font-semibold">{existing.name}</span>. That one will be used, so its history stays together.</p> : (
              <>
                {lookalikes.length > 0 ? (
                  <div className="space-y-2">
                    <p className="text-sm text-muted">Is it one of these?</p>
                    {rows(lookalikes)}
                  </div>
                ) : null}
                <Select label="Counted in" value={custom.kind} onChange={v => setCustom({ ...custom, kind: v as CustomKind })} options={KIND_OPTIONS} />
              </>
            )}
            <Button type="button" onClick={addCustom} fullWidth>{existing ? `Add ${existing.name}` : 'Add exercise'}</Button>
          </div>
        ) : (
          <Button type="button" variant="secondary" size="sm" fullWidth onClick={() => setCustom({ name: typed, kind: 'strength' })}>
            {typed && !sameExercise(index, typed) ? `+ Add “${typed}” as a custom exercise` : '+ Custom exercise'}
          </Button>
        )}
      </div>
    </div>
  )
}
