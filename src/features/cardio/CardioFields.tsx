import { NumberField } from '../../components/ui/NumberField'
import { TextField } from '../../components/ui/TextField'
import { cardioUnits, formatPace, fromShownDistance, toShownDistance } from '../../domain'
import { cn } from '../../lib/cn'
import { ACTIVITIES, activityName, type CardioForm } from './cardioForm'

/** What, how long and how far. Shared by logging a cardio session and correcting a saved one. */
export function CardioFields({ value, onChange }: { value: CardioForm; onChange: (next: CardioForm) => void }) {
  const set = (patch: Partial<CardioForm>) => onChange({ ...value, ...patch })
  const minutes = Math.floor(value.seconds / 60), seconds = value.seconds % 60
  const activity = activityName(value)
  const units = cardioUnits(activity)
  const pace = formatPace(activity, value.seconds, value.distance)
  return (
    <>
      <div className="space-y-2" role="group" aria-label="Activity">
        <p className="text-sm font-medium text-muted" aria-hidden>Activity</p>
        <div className="grid grid-cols-3 gap-2">
          {ACTIVITIES.map(a => (
            <button key={a} type="button" aria-pressed={value.choice === a} onClick={() => set({ choice: a })}
              className={cn('min-h-11 min-w-0 rounded-xl border px-1 text-sm', value.choice === a ? 'border-accent bg-accent font-semibold text-accent-fg' : 'border-border bg-surface text-text')}>
              {a}
            </button>
          ))}
        </div>
      </div>
      {value.choice === 'Other' ? (
        <TextField label="Activity name" value={value.custom} onChange={custom => set({ custom })} placeholder="e.g. Kayak" />
      ) : null}
      <div className="flex items-end gap-2">
        <NumberField className="flex-1" label="Minutes" value={minutes} onChange={m => set({ seconds: m * 60 + seconds })} min={0} max={1439} integer />
        <span aria-hidden className="pb-2 text-2xl font-bold text-muted">:</span>
        <NumberField className="w-20 shrink-0" label="Seconds" value={seconds} onChange={s => set({ seconds: minutes * 60 + s })} min={0} max={59} integer hideSteppers inputClassName="h-12 text-3xl font-bold" />
      </div>
      {/* A new field per unit: a focused one keeps showing what was typed in the old unit. */}
      <NumberField key={units.distance} label={`Distance (${units.distance}, optional)`} value={toShownDistance(activity, value.distance)} integer={units.distance === 'm'}
        onChange={d => set({ distance: fromShownDistance(activity, d) })} min={0} step={units.step} />
      {pace ? <p className="text-sm text-muted">{units.paceMeters == null ? 'Speed' : 'Pace'}: {pace}</p> : null}
    </>
  )
}
