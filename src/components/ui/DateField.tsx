import { useId } from 'react'
import { localDateString } from '../../domain'

/** The date a session belongs to: never in the future. */
export function DateField({ label = 'Date', value, onChange, hint }: { label?: string; value: string; onChange: (date: string) => void; hint?: string }) {
  const id = useId()
  return (
    <div className="flex flex-col gap-2">
      <label htmlFor={id} className="text-sm font-medium text-muted">{label}</label>
      <input
        id={id}
        type="date"
        value={value}
        max={localDateString()}
        onChange={(e) => onChange(e.target.value)}
        className="h-12 w-full rounded-xl border border-border bg-surface px-4 text-base text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
      />
      {hint ? <p className="text-xs text-muted">{hint}</p> : null}
    </div>
  )
}
